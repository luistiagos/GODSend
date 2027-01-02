export interface DownloadCoversFeedback {
  text: string;
  tone: "success" | "warning" | "error";
}

const GENERIC_ERROR =
  "Não foi possível baixar as capas. Confira se o Xbox 360 está ligado e conectado e tente de novo.";

function games(n: number): string {
  return n === 1 ? "1 jogo" : `${n} jogos`;
}

/**
 * Turns the result of `xbox:download-all-covers` into the notice the Library shows. A game whose
 * image did not reach the console must never look like success
 * [[electron-main-baixar-capas-nao-mostra-falha-e-pula-a-capa-cortada_2026-12-31T20-30]].
 * `null` stands for an exception from the IPC call.
 */
export function buildDownloadCoversFeedback(result: unknown): DownloadCoversFeedback {
  const r = (result && typeof result === "object" ? result : {}) as Record<string, unknown>;
  if (typeof r.ok !== "boolean") return { text: GENERIC_ERROR, tone: "error" };
  if (!r.ok) {
    const error = typeof r.error === "string" && r.error.trim() ? r.error : GENERIC_ERROR;
    return { text: error, tone: "error" };
  }

  const uploaded = Number(r.uploaded) || 0;
  const errors = Number(r.errors) || 0;

  if (errors > 0) {
    const failed = errors === 1 ? "1 jogo ficou sem imagem" : `${errors} jogos ficaram sem imagem`;
    const sent = uploaded > 0
      ? ` ${games(uploaded)} ${uploaded === 1 ? "recebeu" : "receberam"} as imagens.`
      : "";
    return {
      text: `${failed}.${sent} Confira se o Xbox 360 continua ligado na Aurora e se há espaço livre no disco dele, e toque em Baixar capas de novo.`,
      tone: uploaded > 0 ? "warning" : "error",
    };
  }

  if (uploaded > 0) {
    return { text: "Atualize os dados no Aurora para as mudanças aparecerem", tone: "success" };
  }
  return { text: "Nenhuma imagem nova para baixar: os jogos já têm capa ou não há imagem disponível.", tone: "success" };
}
