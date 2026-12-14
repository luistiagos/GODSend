import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';

const require = createRequire(import.meta.url);
const { chromium } = require('C:/projects/Downloader-XBOX360-XEX-HDD-Games/src/electron-app/node_modules/playwright');

const baseDir = 'c:/projects/Downloader-XBOX360-XEX-HDD-Games/scratch/xbox_one_tutorial';
const cardsDir = path.join(baseDir, 'cards');
const ovDir = path.join(baseDir, 'overlays');
fs.mkdirSync(cardsDir, { recursive: true });
fs.mkdirSync(ovDir, { recursive: true });

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const page = await browser.newPage({ viewport: { width: 1280, height: 720 } });

// =========================================================================
// 1. Xbox Controller Pause / Save / Start / Select Visual Guide Card
// =========================================================================
await page.setContent(`<!doctype html>
<html><head><meta charset="utf-8"><style>
* { box-sizing: border-box; margin: 0; padding: 0; }
body {
  width: 1280px; height: 720px; overflow: hidden;
  font-family: 'Segoe UI', system-ui, -apple-system, sans-serif;
  background: radial-gradient(circle at 50% 25%, #12291e 0%, #0d1218 58%, #090b0f 100%);
  color: #f8fafc;
  display: flex; flex-direction: column; align-items: center;
  padding: 28px 46px 115px;
}
.pill {
  background: rgba(34,197,94,0.12); border: 1.5px solid #22c55e;
  color: #4ade80; font-size: 13px; font-weight: 800; letter-spacing: 1.5px;
  padding: 5px 16px; border-radius: 999px; text-transform: uppercase; margin-bottom: 10px;
}
h1 { font-size: 34px; font-weight: 800; letter-spacing: -0.5px; text-align: center; margin-bottom: 6px; }
.sub { font-size: 16px; color: #94a3b8; text-align: center; margin-bottom: 22px; }
.stage {
  display: grid; grid-template-columns: 1.15fr 1fr; gap: 28px;
  width: 100%; max-width: 1160px; align-items: center; flex: 1;
}
.diagram-box {
  background: rgba(255,255,255,0.03); border: 1.5px solid rgba(255,255,255,0.1);
  border-radius: 20px; padding: 14px 18px; display: flex; flex-direction: column; align-items: center;
}
.cards { display: flex; flex-direction: column; gap: 14px; }
.card {
  background: rgba(255,255,255,0.04); border: 1.5px solid rgba(255,255,255,0.12);
  border-radius: 16px; padding: 15px 18px;
}
.card.main {
  background: rgba(16, 185, 129, 0.09); border-color: #22c55e;
  box-shadow: 0 0 28px rgba(34,197,94,0.18);
}
.card-tag {
  display: inline-block; font-size: 11.5px; font-weight: 800; padding: 3px 9px;
  border-radius: 6px; margin-bottom: 6px; text-transform: uppercase;
}
.card.main .card-tag { background: #22c55e; color: #052e16; }
.card.sec .card-tag { background: #38bdf8; color: #082f49; }
.card h2 { font-size: 19px; font-weight: 800; margin-bottom: 6px; }
.card p { font-size: 14.5px; color: #cbd5e1; line-height: 1.45; }
.badge {
  display: inline-block; background: #1e293b; border: 1.5px solid #4ade80;
  color: #86efac; font-weight: 800; padding: 1px 8px; border-radius: 6px; font-size: 13.5px;
}
.badge.blue { border-color: #38bdf8; color: #7dd3fc; }
</style></head><body>
  <div class="pill">COMANDOS NO CONTROLE DO XBOX</div>
  <h1>Como abrir o Menu de Pausa e Salvar</h1>
  <p class="sub">No navegador do Xbox, use esta combinação simples para pausar, salvar ou voltar ao catálogo</p>

  <div class="stage">
    <div class="diagram-box">
      <svg width="560" height="365" viewBox="0 0 560 365" fill="none" xmlns="http://www.w3.org/2000/svg">
        <!-- Top Shoulder Triggers (LT / RT) callout -->
        <rect x="82" y="22" width="128" height="34" rx="10" fill="#064e3b" stroke="#22c55e" stroke-width="2.5"/>
        <text x="146" y="44" fill="#86efac" font-size="15" font-weight="800" text-anchor="middle">SEGURE LT</text>
        <path d="M146 56 L170 86" stroke="#22c55e" stroke-width="3" stroke-dasharray="4 3"/>

        <rect x="350" y="22" width="128" height="34" rx="10" fill="#0c4a6e" stroke="#38bdf8" stroke-width="2.5"/>
        <text x="414" y="44" fill="#7dd3fc" font-size="15" font-weight="800" text-anchor="middle">SEGURE RT</text>
        <path d="M414 56 L390 86" stroke="#38bdf8" stroke-width="3" stroke-dasharray="4 3"/>

        <!-- Controller Body -->
        <path d="M138 110 C150 86 184 82 222 88 L338 88 C376 82 410 86 422 110 L458 212 C474 260 456 306 418 310 C392 312 372 284 352 258 L208 258 C188 284 168 312 142 310 C104 306 86 260 102 212 Z"
              fill="#1e293b" stroke="#475569" stroke-width="3"/>
        <!-- Left Trigger / Bumper -->
        <path d="M150 96 Q178 74 214 86 L208 102 Q176 94 148 106 Z" fill="#22c55e" stroke="#86efac" stroke-width="2"/>
        <!-- Right Trigger / Bumper -->
        <path d="M410 96 Q382 74 346 86 L352 102 Q384 94 412 106 Z" fill="#38bdf8" stroke="#7dd3fc" stroke-width="2"/>

        <!-- Xbox Home button -->
        <circle cx="280" cy="126" r="16" fill="#0f172a" stroke="#94a3b8" stroke-width="2"/>
        <path d="M273 120 L287 132 M287 120 L273 132" stroke="#cbd5e1" stroke-width="2.5" stroke-linecap="round"/>

        <!-- View & Menu buttons -->
        <circle cx="246" cy="156" r="8" fill="#0f172a" stroke="#64748b" stroke-width="1.8"/>
        <circle cx="314" cy="156" r="8" fill="#0f172a" stroke="#64748b" stroke-width="1.8"/>

        <!-- Left Stick (L3) Highlighted in Green -->
        <circle cx="192" cy="162" r="28" fill="rgba(34,197,94,0.22)" stroke="#22c55e" stroke-width="3"/>
        <circle cx="192" cy="162" r="19" fill="#0f172a" stroke="#4ade80" stroke-width="2.5"/>
        <text x="192" y="167" fill="#86efac" font-size="13" font-weight="800" text-anchor="middle">L3</text>

        <!-- D-Pad -->
        <path d="M225 202 H243 V184 H259 V202 H277 V218 H259 V236 H243 V218 H225 Z" fill="#0f172a" stroke="#64748b" stroke-width="2"/>

        <!-- Right Stick (R3) Highlighted in Blue -->
        <circle cx="320" cy="212" r="26" fill="rgba(56,189,248,0.18)" stroke="#38bdf8" stroke-width="3"/>
        <circle cx="320" cy="212" r="18" fill="#0f172a" stroke="#7dd3fc" stroke-width="2.5"/>
        <text x="320" y="217" fill="#7dd3fc" font-size="13" font-weight="800" text-anchor="middle">R3</text>

        <!-- Face buttons Y X B A -->
        <circle cx="372" cy="134" r="10" fill="#0f172a" stroke="#facc15" stroke-width="2"/>
        <text x="372" y="138" fill="#facc15" font-size="11" font-weight="800" text-anchor="middle">Y</text>
        <circle cx="348" cy="158" r="10" fill="#0f172a" stroke="#60a5fa" stroke-width="2"/>
        <text x="348" y="162" fill="#60a5fa" font-size="11" font-weight="800" text-anchor="middle">X</text>
        <circle cx="396" cy="158" r="10" fill="#0f172a" stroke="#f87171" stroke-width="2"/>
        <text x="396" y="162" fill="#f87171" font-size="11" font-weight="800" text-anchor="middle">B</text>
        <circle cx="372" cy="182" r="10" fill="#0f172a" stroke="#4ade80" stroke-width="2"/>
        <text x="372" y="186" fill="#4ade80" font-size="11" font-weight="800" text-anchor="middle">A</text>

        <!-- Bottom labels pointing to L3 and R3 -->
        <rect x="44" y="318" width="215" height="36" rx="10" fill="#064e3b" stroke="#22c55e" stroke-width="2"/>
        <text x="151" y="341" fill="#ecfdf5" font-size="13.5" font-weight="700" text-anchor="middle">Clique p/ dentro (Analógico Esq.)</text>
        <path d="M164 318 L184 192" stroke="#22c55e" stroke-width="2.5" stroke-dasharray="4 3"/>

        <rect x="292" y="318" width="224" height="36" rx="10" fill="#0c4a6e" stroke="#38bdf8" stroke-width="2"/>
        <text x="404" y="341" fill="#e0f2fe" font-size="13.5" font-weight="700" text-anchor="middle">Clique p/ dentro (Analógico Dir.)</text>
        <path d="M366 318 L328 240" stroke="#38bdf8" stroke-width="2.5" stroke-dasharray="4 3"/>
      </svg>
    </div>

    <div class="cards">
      <div class="card main">
        <div class="card-tag">ABRIR MENU DO SISTEMA (SALVAR / SAIR)</div>
        <h2>Segure <span class="badge">LT</span> + aperte <span class="badge">Analógico Esquerdo</span></h2>
        <p>Abre a tela de pausa com as opções <b>Save States</b> (salvar e carregar sua fase), <b>Ver controles</b> e <b>Voltar ao catálogo</b>.</p>
      </div>

      <div class="card sec">
        <div class="card-tag">START E SELECT DENTRO DOS JOGOS</div>
        <h2>Botões alternativos no Xbox</h2>
        <p style="margin-bottom:6px">• <b>Start (iniciar jogo):</b> segure <span class="badge blue">RT</span> + aperte <span class="badge blue">Analógico Direito</span></p>
        <p>• <b>Select (opções / fichas):</b> segure <span class="badge blue">RT</span> + aperte <span class="badge blue">Analógico Esquerdo</span></p>
      </div>
    </div>
  </div>
</body></html>`);
await page.screenshot({ path: path.join(cardsDir, 'card_xbox_controls_guide.png') });
console.log('Rendered card_xbox_controls_guide.png');

// Helper for transparent 1280x720 RGBA overlays
async function renderOverlay(filename, bodyHtml) {
  await page.setContent(`<!doctype html>
  <html><head><meta charset="utf-8"><style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body { width: 1280px; height: 720px; overflow: hidden; background: transparent !important; font-family: 'Segoe UI', system-ui, sans-serif; }
  .box {
    position: absolute; border-radius: 12px; border: 4px solid #22c55e;
    background: rgba(34, 197, 94, 0.12);
    box-shadow: 0 0 24px rgba(34, 197, 94, 0.72);
  }
  .box.cyan {
    border-color: #00d2ff; background: rgba(0, 210, 255, 0.11);
    box-shadow: 0 0 24px rgba(0, 210, 255, 0.72);
  }
  .callout {
    position: absolute; background: rgba(10, 17, 26, 0.95);
    border: 2.5px solid #22c55e; border-radius: 16px;
    padding: 16px 22px; color: #f8fafc;
    box-shadow: 0 16px 40px rgba(0,0,0,0.82);
  }
  .callout.cyan { border-color: #00d2ff; }
  .tag {
    display: inline-block; font-size: 12px; font-weight: 800; color: #052e16;
    background: #22c55e; padding: 3px 10px; border-radius: 6px; margin-bottom: 7px; letter-spacing: 0.6px;
  }
  .callout.cyan .tag { background: #00d2ff; color: #041824; }
  .callout h2 { font-size: 23px; font-weight: 800; margin-bottom: 6px; line-height: 1.25; }
  .callout p { font-size: 16.5px; color: #cbd5e1; line-height: 1.45; }
  .kbd {
    display: inline-flex; align-items: center; justify-content: center;
    padding: 1px 9px; border-radius: 7px; background: #1e293b;
    border: 1.5px solid #4ade80; color: #86efac; font-weight: 800; font-size: 15px;
  }
  .num-badge {
    position: absolute; width: 32px; height: 32px; border-radius: 50%;
    background: #22c55e; color: #052e16; font-weight: 900; font-size: 17px;
    display: flex; align-items: center; justify-content: center;
    box-shadow: 0 4px 12px rgba(0,0,0,0.6);
  }
  </style></head><body>${bodyHtml}</body></html>`);
  await page.screenshot({ path: path.join(ovDir, filename), omitBackground: true });
  console.log('Rendered overlay:', filename);
}

// Overlay 1: Xbox Guide -> My games & apps
await renderOverlay('ov_01_guide_mygames.png', `
  <div class="box" style="left:50px; top:192px; width:356px; height:68px;"></div>
  <svg style="position:absolute; inset:0;" width="1280" height="720">
    <path d="M476 226 L414 226" stroke="#22c55e" stroke-width="4" stroke-linecap="round"/>
    <polygon points="409,226 423,218 423,234" fill="#22c55e"/>
  </svg>
  <div class="callout" style="left:480px; top:165px; width:560px;">
    <div class="tag">PASSO 1 • MENU DO XBOX</div>
    <h2>Abra "Meus jogos e apps"</h2>
    <p>Aperte o botão central do Xbox no controle e selecione <b>My games &amp; apps</b> (Meus jogos e apps).</p>
  </div>
`);

// Overlay 2: My games & apps -> See all
await renderOverlay('ov_02_see_all.png', `
  <div class="box" style="left:108px; top:70px; width:348px; height:68px;"></div>
  <svg style="position:absolute; inset:0;" width="1280" height="720">
    <path d="M512 104 L464 104" stroke="#22c55e" stroke-width="4" stroke-linecap="round"/>
    <polygon points="459,104 473,96 473,112" fill="#22c55e"/>
  </svg>
  <div class="callout" style="left:516px; top:66px; width:540px;">
    <div class="tag">PASSO 2 • VER TUDO</div>
    <h2>Clique em "Ver tudo" (See all)</h2>
    <p>Entre na primeira opção no topo para mostrar todos os jogos e aplicativos do console.</p>
  </div>
`);

// Overlay 3: Apps -> Microsoft Edge
await renderOverlay('ov_03_apps_edge.png', `
  <div class="box cyan" style="left:36px; top:245px; width:246px; height:43px;"></div>
  <div class="num-badge" style="left:266px; top:232px; background:#00d2ff; color:#041824;">1</div>

  <div class="box" style="left:1082px; top:196px; width:150px; height:146px;"></div>
  <div class="num-badge" style="left:1066px; top:182px;">2</div>

  <svg style="position:absolute; inset:0;" width="1280" height="720">
    <path d="M975 495 Q1115 475 1152 350" fill="none" stroke="#22c55e" stroke-width="4" stroke-linecap="round"/>
    <polygon points="1154,344 1142,354 1156,360" fill="#22c55e"/>
  </svg>
  <div class="callout" style="left:336px; top:438px; width:640px;">
    <div class="tag">PASSO 3 • ABRIR NAVEGADOR</div>
    <h2>Vá em "Apps" e abra o Microsoft Edge</h2>
    <p>Na coluna da esquerda escolha <b>Apps</b> e clique no ícone azul e verde do <b>Microsoft Edge</b>.</p>
  </div>
`);

// Overlay 4: Xbox Edge Menu -> Use game controls (also cleanly replaces old URL bar and English background alert!)
await renderOverlay('ov_04_game_controls.png', `
  <!-- Clean replacement over the old URL text in the source video -->
  <div style="position:absolute; left:156px; top:39px; width:280px; height:32px; background:#2b2b2b; border-radius:4px; display:flex; align-items:center; padding:0 10px; gap:6px;">
    <span style="color:#9ca3af; font-size:12px;">🔒</span>
    <span style="color:#f8fafc; font-size:13.5px; font-weight:600;">https://play.digitalstoregames.com/</span>
  </div>

  <!-- Soft dark scrim covering the old English center popup text behind our Portuguese card -->
  <div style="position:absolute; left:95px; top:242px; width:730px; height:255px; background:rgba(12,14,18,0.94); border-radius:16px;"></div>

  <!-- Clean Portuguese explanation -->
  <div class="callout cyan" style="left:102px; top:248px; width:712px;">
    <div class="tag">DICA ESSENCIAL NO XBOX</div>
    <h2>Troque para "Usar controles do jogo"</h2>
    <p style="margin-bottom:8px;">Se o analógico estiver mexendo uma setinha de mouse em vez dos menus do site:</p>
    <p>1. Aperte o botão <span class="kbd">☰ Menu</span> (3 barrinhas) no controle do Xbox.<br>
       2. Escolha a primeira opção: <b>Usar controles do jogo</b> (<i>Use game controls</i>).</p>
  </div>

  <div class="box" style="left:830px; top:122px; width:376px; height:40px;"></div>
  <svg style="position:absolute; inset:0;" width="1280" height="720">
    <path d="M778 248 Q800 180 826 146" fill="none" stroke="#22c55e" stroke-width="4" stroke-linecap="round"/>
    <polygon points="830,141 816,146 827,156" fill="#22c55e"/>
  </svg>
`);

await browser.close();
