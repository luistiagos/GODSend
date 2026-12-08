package app

import (
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/cookiejar"
	"net/url"
	"os"
	"strings"
	"time"
)

const (
	archiveCredentialDomainDefault = "archive.org"
	archiveLoginURL                = "https://archive.org/account/login"
	archiveBaseURL                 = "https://archive.org/"
	archiveAutoLoginCooldown       = 2 * time.Minute // after a SUCCESSFUL login: parallel workers share it instead of re-logging
	archiveAutoLoginAttempts       = 2               // login tries per refresh round
	archiveCredentialTimeout       = 10 * time.Second
	archiveLoginTimeout            = 30 * time.Second
	archiveUserAgent               = "Mozilla/5.0 (Linux; Android 6.0; Nexus 5 Build/MRA58N) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/138.0.0.0 Mobile Safari/537.36"
	archiveAcceptHeader            = "text/html,application/xhtml+xml,application/xml;q=0.9,image/avif,image/webp,image/apng,*/*;q=0.8,application/signed-exchange;v=b3;q=0.7"
	archiveAcceptLanguage          = "pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7"
)

// archiveAutoLoginRetryDelay is the minimum wait after a FAILED shared-account
// login. A failure used to lock every later request out for archiveAutoLoginCooldown,
// leaving restricted items to be fetched anonymously (HTTP 401, chamado #541).
var archiveAutoLoginRetryDelay = 5 * time.Second

var archiveCredentialURLs = []string{
	"https://emuladores.pythonanywhere.com/api/credentials",
	"https://emuladores.pythonanywhere.com/credentials",
}

type archiveCredential struct {
	User     string `json:"user"`
	Password string `json:"password"`
}

func newIACookieJar() http.CookieJar {
	jar, _ := cookiejar.New(nil)
	return jar
}

func archiveBaseParsedURL() *url.URL {
	u, _ := url.Parse(archiveBaseURL)
	return u
}

func parseIACookieHeader(cookieHeader string) []*http.Cookie {
	var cookies []*http.Cookie
	for _, part := range strings.Split(cookieHeader, ";") {
		part = strings.TrimSpace(part)
		if part == "" {
			continue
		}
		name, value, ok := strings.Cut(part, "=")
		if !ok {
			continue
		}
		name = strings.TrimSpace(name)
		value = strings.TrimSpace(value)
		if name == "" || value == "" {
			continue
		}
		cookies = append(cookies, &http.Cookie{
			Name:   name,
			Value:  value,
			Path:   "/",
			Domain: ".archive.org",
			Secure: true,
		})
	}
	return cookies
}

func (a *App) seedIACookieJar(cookieHeader string) {
	if a == nil || a.IAHTTPClient == nil || a.IAHTTPClient.Jar == nil {
		return
	}
	if cookieHeader == "" {
		return
	}
	cookies := parseIACookieHeader(cookieHeader)
	if len(cookies) == 0 {
		return
	}
	a.IAHTTPClient.Jar.SetCookies(archiveBaseParsedURL(), cookies)
}

func (a *App) hasArchiveSessionCookie() bool {
	if a == nil || a.IAHTTPClient == nil || a.IAHTTPClient.Jar == nil {
		return false
	}
	for _, c := range a.IAHTTPClient.Jar.Cookies(archiveBaseParsedURL()) {
		if c.Name == "logged-in-sig" && c.Value != "" {
			return true
		}
	}
	return false
}

func archiveCredentialDomain() string {
	if v := strings.TrimSpace(os.Getenv("ARCHIVE_CREDENTIAL_DOMAIN")); v != "" {
		return v
	}
	return archiveCredentialDomainDefault
}

func fetchArchiveCredential() (*archiveCredential, error) {
	client := &http.Client{Timeout: archiveCredentialTimeout}
	params := url.Values{"domain": {archiveCredentialDomain()}}
	var lastErr error

	for _, baseURL := range archiveCredentialURLs {
		reqURL := baseURL + "?" + params.Encode()
		resp, err := client.Get(reqURL)
		if err != nil {
			lastErr = fmt.Errorf("%s: %w", baseURL, err)
			continue
		}

		var cred archiveCredential
		body, readErr := io.ReadAll(resp.Body)
		resp.Body.Close()
		if readErr != nil {
			lastErr = fmt.Errorf("%s: read body: %w", baseURL, readErr)
			continue
		}
		if resp.StatusCode < 200 || resp.StatusCode >= 300 {
			lastErr = fmt.Errorf("%s: HTTP %d", baseURL, resp.StatusCode)
			continue
		}
		if err := json.Unmarshal(body, &cred); err != nil {
			lastErr = fmt.Errorf("%s: decode JSON: %w", baseURL, err)
			continue
		}
		if cred.User == "" || cred.Password == "" {
			lastErr = fmt.Errorf("%s: credentials missing user/password", baseURL)
			continue
		}
		return &cred, nil
	}

	if lastErr == nil {
		lastErr = fmt.Errorf("no credential endpoint returned usable credentials")
	}
	return nil, lastErr
}

func (a *App) loginArchiveWithSharedCredentials() error {
	cred, err := fetchArchiveCredential()
	if err != nil {
		return fmt.Errorf("fetch shared credentials: %w", err)
	}

	form := url.Values{
		"username":     {cred.User},
		"password":     {cred.Password},
		"remember":     {"false"},
		"referer":      {archiveBaseURL},
		"login":        {"true"},
		"submit_by_js": {"true"},
	}

	client := a.IAHTTPClient
	if client == nil {
		client = &http.Client{Timeout: 0, Jar: newIACookieJar()}
		a.IAHTTPClient = client
	}
	if client.Jar == nil {
		client.Jar = newIACookieJar()
	}

	req, err := http.NewRequest("POST", archiveLoginURL, strings.NewReader(form.Encode()))
	if err != nil {
		return err
	}
	req.Header.Set("Accept", archiveAcceptHeader)
	req.Header.Set("Accept-Language", archiveAcceptLanguage)
	req.Header.Set("Cache-Control", "no-cache")
	req.Header.Set("Pragma", "no-cache")
	req.Header.Set("Content-Type", "application/x-www-form-urlencoded")
	req.Header.Set("Origin", "https://archive.org")
	req.Header.Set("Referer", archiveBaseURL)
	req.Header.Set("User-Agent", archiveUserAgent)

	req.AddCookie(&http.Cookie{Name: "view-search", Value: "tiles"})
	req.AddCookie(&http.Cookie{Name: "showdetails-search", Value: ""})
	req.AddCookie(&http.Cookie{Name: "abtest-identifier", Value: "d0d04c4f533586e2773d3b9db9398fd7"})
	req.AddCookie(&http.Cookie{Name: "test-cookie", Value: "1"})

	loginClient := *client
	loginClient.Timeout = archiveLoginTimeout
	resp, err := loginClient.Do(req)
	if err != nil {
		return fmt.Errorf("archive login request: %w", err)
	}
	io.Copy(io.Discard, resp.Body)
	resp.Body.Close()

	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return fmt.Errorf("archive login returned HTTP %d", resp.StatusCode)
	}
	if !a.hasArchiveSessionCookie() {
		return fmt.Errorf("archive login succeeded but no logged-in session cookie was stored")
	}
	return nil
}

// hasUserAuthorization reports whether the user's own Authorization header (Settings)
// is still trusted. After a 401/403 it is dropped and the shared account takes over.
func (a *App) hasUserAuthorization() bool {
	return a.IAAuthorizationHeader != "" && !a.iaUserCredsRejected.Load()
}

// hasUserCookie is the same for the user's own cookie header.
func (a *App) hasUserCookie() bool {
	return a.IACookieHeader != "" && !a.iaUserCredsRejected.Load()
}

// doSharedLogin is the real archive.org login, or the test double.
func (a *App) doSharedLogin() error {
	if a.loginSharedFn != nil {
		return a.loginSharedFn()
	}
	return a.loginArchiveWithSharedCredentials()
}

// loginSharedWithRetryLocked logs in with the shared account, trying up to
// archiveAutoLoginAttempts times. The caller holds iaAutoLoginMu. A previous
// failure is waited out (archiveAutoLoginRetryDelay) instead of being returned.
func (a *App) loginSharedWithRetryLocked() error {
	if a.iaAutoLoginLastErr != nil {
		if wait := archiveAutoLoginRetryDelay - time.Since(a.iaAutoLoginLastAttempt); wait > 0 {
			time.Sleep(wait)
		}
	}
	var err error
	for attempt := 1; attempt <= archiveAutoLoginAttempts; attempt++ {
		if attempt > 1 {
			time.Sleep(archiveAutoLoginRetryDelay)
		}
		if err = a.doSharedLogin(); err == nil {
			break
		}
		a.Logf("[WARN] Internet Archive: shared-account login attempt %d/%d failed: %v", attempt, archiveAutoLoginAttempts, err)
	}
	a.iaAutoLoginLastAttempt = time.Now()
	a.iaAutoLoginLastErr = err
	a.iaLoginGen.Add(1)
	return err
}

// EnsureIAAuthSession logs in with the shared account when the request has no
// session yet. It makes one attempt only (it runs on every request, including
// public catalog reads); a failure is retried by RefreshIAAuthSession on the 401.
func (a *App) EnsureIAAuthSession() error {
	if a == nil {
		return fmt.Errorf("nil app")
	}
	if a.hasUserAuthorization() || a.hasArchiveSessionCookie() {
		return nil
	}

	gen := a.iaLoginGen.Load()
	a.iaAutoLoginMu.Lock()
	defer a.iaAutoLoginMu.Unlock()

	if a.hasUserAuthorization() || a.hasArchiveSessionCookie() {
		return nil
	}
	if a.iaLoginGen.Load() != gen {
		return a.iaAutoLoginLastErr // another caller just tried while we queued
	}
	if a.iaAutoLoginLastErr != nil && time.Since(a.iaAutoLoginLastAttempt) < archiveAutoLoginRetryDelay {
		return a.iaAutoLoginLastErr
	}

	err := a.doSharedLogin()
	a.iaAutoLoginLastAttempt = time.Now()
	a.iaAutoLoginLastErr = err
	a.iaLoginGen.Add(1)
	if err != nil {
		a.Logf("[WARN] Internet Archive: automatic shared-account login failed: %v", err)
		return err
	}

	a.Logf("[INFO] Internet Archive: automatic shared-account login succeeded")
	return nil
}

// IAAuthDiagnostic describes, without any secret, why an archive.org request may
// have gone out unauthenticated. It is appended to 401/403 errors so telemetry
// can tell a missing/stale user cookie from a failed shared-account login.
func (a *App) IAAuthDiagnostic() string {
	if a == nil {
		return "app=nil"
	}
	state := func(set bool) string {
		if set {
			return "sim"
		}
		return "nao"
	}
	userCreds := func(value string) string {
		switch {
		case value == "":
			return "nao"
		case a.iaUserCredsRejected.Load():
			return "rejeitado"
		}
		return "sim"
	}
	diag := fmt.Sprintf("cookie_do_usuario=%s authorization_do_usuario=%s sessao_no_jar=%s",
		userCreds(a.IACookieHeader), userCreds(a.IAAuthorizationHeader), state(a.hasArchiveSessionCookie()))
	if !a.iaAutoLoginMu.TryLock() {
		return diag + " login_compartilhado=em_andamento"
	}
	defer a.iaAutoLoginMu.Unlock()
	if a.iaAutoLoginLastAttempt.IsZero() {
		return diag + " login_compartilhado=nunca_tentado"
	}
	ago := time.Since(a.iaAutoLoginLastAttempt).Round(time.Second)
	if a.iaAutoLoginLastErr != nil {
		return fmt.Sprintf("%s login_compartilhado=falhou_ha_%s: %v", diag, ago, a.iaAutoLoginLastErr)
	}
	return fmt.Sprintf("%s login_compartilhado=ok_ha_%s", diag, ago)
}

// RefreshIAAuthSession forces a fresh shared-account login when an active
// archive.org download receives 401/403 (e.g. session cookie expired after >1h).
// An explicit user cookie/Authorization that draws the 401 is dropped for this run
// (iaUserCredsRejected). After a failed login it waits archiveAutoLoginRetryDelay and
// retries; after a successful one, parallel 401s share it for archiveAutoLoginCooldown.
func (a *App) RefreshIAAuthSession() error {
	if a == nil {
		return fmt.Errorf("nil app")
	}
	gen := a.iaLoginGen.Load()
	a.iaAutoLoginMu.Lock()
	defer a.iaAutoLoginMu.Unlock()

	switch {
	case a.hasUserAuthorization() || a.hasUserCookie():
		// The user's own cookie/Authorization just drew a 401/403 (expired or not
		// valid for this item): it used to be trusted forever and the shared account
		// was never used. Drop it for this run and fall through to the shared login.
		// The value saved in Settings is left untouched.
		a.iaUserCredsRejected.Store(true)
		a.Logf("[WARN] Internet Archive: o cookie/Authorization salvo foi recusado (401/403); usando a conta compartilhada nesta execucao")
	case a.iaLoginGen.Load() != gen:
		// Another caller logged in (or failed) while we queued for the lock.
		return a.iaAutoLoginLastErr
	case a.iaAutoLoginLastErr == nil && a.hasArchiveSessionCookie() && time.Since(a.iaAutoLoginLastAttempt) < archiveAutoLoginCooldown:
		// Fresh session from a successful login: parallel 401s do not re-login.
		return nil
	}
	// Expire session cookies in place inside the existing thread-safe CookieJar
	// rather than reassigning a.IAHTTPClient.Jar (which net/http reads unlocked
	// from concurrent worker goroutines).
	if a.IAHTTPClient != nil && a.IAHTTPClient.Jar != nil {
		a.IAHTTPClient.Jar.SetCookies(archiveBaseParsedURL(), []*http.Cookie{
			{Name: "logged-in-sig", Value: "", Path: "/", Domain: ".archive.org", MaxAge: -1, Expires: time.Unix(0, 0)},
			{Name: "logged-in-user", Value: "", Path: "/", Domain: ".archive.org", MaxAge: -1, Expires: time.Unix(0, 0)},
		})
	}
	err := a.loginSharedWithRetryLocked()
	if err != nil {
		a.Logf("[WARN] Internet Archive: session refresh failed: %v", err)
		return err
	}
	a.Logf("[INFO] Internet Archive: session refreshed after 401/403")
	return nil
}
