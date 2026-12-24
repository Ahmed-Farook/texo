/** Things on top of the page that Android's Back button closes first, the latest one first. */
const open: (() => void)[] = [];

export function closeOnBack(close: () => void): () => void {
  open.push(close);
  return () => {
    const i = open.lastIndexOf(close);
    if (i >= 0) open.splice(i, 1);
  };
}

/** Returns whether there was something to close. */
export function handleBack(): boolean {
  const close = open[open.length - 1];
  close?.();
  return Boolean(close);
}
