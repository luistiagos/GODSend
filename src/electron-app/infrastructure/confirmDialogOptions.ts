export const CONFIRM_DIALOG_TITLE = "XboxCompanion";

export interface ConfirmMessageBoxOptions {
  type: "question";
  title: string;
  message: string;
  buttons: string[];
  defaultId: number;
  cancelId: number;
  noLink: boolean;
}

export function buildConfirmMessageBoxOptions(message: unknown): ConfirmMessageBoxOptions {
  return {
    type: "question",
    title: CONFIRM_DIALOG_TITLE,
    message: String(message ?? ""),
    buttons: ["OK", "Cancelar"],
    defaultId: 0,
    cancelId: 1,
    noLink: true,
  };
}
