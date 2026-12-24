import { useEffect, useRef } from 'react'
import { pushBackHandler } from './backStack'

/** While `active`, the phone's Back calls `onBack` (e.g. to close this panel) instead of leaving the page. */
export function useBackHandler(active: boolean, onBack: () => void): void {
  const onBackRef = useRef(onBack)
  onBackRef.current = onBack
  useEffect(() => {
    if (!active) return
    return pushBackHandler(() => onBackRef.current())
  }, [active])
}
