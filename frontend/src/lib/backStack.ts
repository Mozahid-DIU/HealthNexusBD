/**
 * What the phone's Back (button or edge swipe) should close first: open menus, sheets,
 * dialogs and panels register here, innermost last. Back closes the top one before it
 * ever leaves the page.
 */
type BackHandler = () => void

const stack: Array<{ id: symbol; handle: BackHandler }> = []

/** Register while open; call the returned function on close. */
export function pushBackHandler(handle: BackHandler): () => void {
  const id = Symbol('back')
  stack.push({ id, handle })
  return () => {
    const index = stack.findIndex((entry) => entry.id === id)
    if (index !== -1) stack.splice(index, 1)
  }
}

/** Close the topmost open surface. False when nothing was open. */
export function closeTopSurface(): boolean {
  const top = stack[stack.length - 1]
  if (!top) return false
  top.handle()
  return true
}
