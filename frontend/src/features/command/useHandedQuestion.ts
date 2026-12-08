import { useEffect, useRef } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import type { HandedQuestion } from './api'

/**
 * A question the command bar handed to this page ("what did my doctor give me?"), used
 * once: the navigation state is cleared so going back or reloading does not ask again.
 */
export function useHandedQuestion(use: (question: string) => void, ready = true) {
  const location = useLocation()
  const navigate = useNavigate()
  const done = useRef<string | null>(null)
  const question = (location.state as HandedQuestion | null)?.handedQuestion

  useEffect(() => {
    if (!ready || !question || done.current === location.key) return
    done.current = location.key
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null })
    use(question)
  }, [ready, question, location.key, location.pathname, location.search, navigate, use])
}
