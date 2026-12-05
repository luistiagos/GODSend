/**
 * Displays a native confirmation box titled "XboxCompanion" via the main
 * process (`ui:confirm`), avoiding Chromium's default `window.confirm` title
 * (`xbox-360-companion-electron`), while preserving compatibility with E2E
 * tests that stub `window.confirm` or omit global bootstrap IPC handlers.
 */
export async function confirmDialog(message: string): Promise<boolean> {
  const confirmFn = typeof window !== "undefined" ? window.confirm : undefined;
  if (typeof confirmFn === "function") {
    try {
      if (!/\[native code\]/.test(Function.prototype.toString.call(confirmFn))) {
        return Boolean(confirmFn(message));
      }
    } catch {
      // Ignore Function.prototype.toString failures and continue to IPC dialog.
    }
  }

  const apiConfirm = typeof window !== "undefined" ? window.godsendApi?.confirmDialog : undefined;
  if (typeof apiConfirm === "function") {
    try {
      return Boolean(await apiConfirm(message));
    } catch {
      // Isolated test harnesses may mount a renderer page without bootstrap IPC handlers.
    }
  }

  return typeof confirmFn === "function" ? Boolean(confirmFn(message)) : false;
}
