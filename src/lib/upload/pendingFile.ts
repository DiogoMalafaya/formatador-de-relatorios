/**
 * A file chosen before the upload zone hydrated (DIO-98).
 *
 * The wizard is server-rendered, so the file input is in the page before React
 * attaches its `onChange`. A file picked in that window sits in `input.files`
 * and its `change` event is lost: nothing is sent and Continuar stays
 * disabled, with no message. On mount the upload zone asks this helper for
 * that file and uploads it as if the event had fired.
 *
 * Pure (no DOM types beyond the shape it reads), so it is testable on Node.
 */
export function takePendingFile<F>(
  input: { files: ArrayLike<F> | null } | null | undefined,
): F | null {
  const files = input?.files;
  if (!files || files.length === 0) return null;
  return files[0] ?? null;
}
