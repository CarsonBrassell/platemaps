/**
 * True while a modal is on screen. For a sheet that opens by itself (sign-up,
 * "switch city?"): two dialogs stacked at launch read as a broken app, so the
 * later one waits its turn.
 *
 * `own` is the asking sheet's own marker: a press inside the open sheet
 * restarts its timer too, and it must not find itself.
 */
export function anotherDialogOpen(own?: string): boolean {
  const dialogs = document.querySelectorAll<HTMLElement>(
    '[role="dialog"],[role="alertdialog"],[aria-modal="true"],dialog[open]',
  );
  return Array.from(dialogs).some(
    (el) =>
      !(own && el.closest(own)) &&
      !el.closest('[aria-hidden="true"],[inert]') &&
      el.getClientRects().length > 0,
  );
}
