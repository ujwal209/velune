import { useReducedMotion } from 'motion/react'
import * as motion from 'motion/react-m'

export function LoadingScreen({ message = 'Loading Velune', inline = false }: { message?: string; inline?: boolean } = {}) {
  const reduced = useReducedMotion()
  return <div className={inline ? 'velune-loading velune-loading-inline' : 'velune-loading velune-loading-screen'} role="status" aria-live="polite">
    <div className="velune-loading-brand" aria-hidden="true">
      <span className="velune-loading-mark"><img src="/velune.svg" alt="" width={54} height={54} /></span>
      <span className="velune-loading-wordmark">velune<span>.</span></span>
    </div>
    <span className="velune-loading-track" aria-hidden="true"><motion.span initial={false} animate={reduced ? { x: '75%' } : { x: ['-100%', '250%'] }} transition={reduced ? { duration: 0 } : { duration: 1.1, repeat: Infinity, ease: 'easeInOut' }} /></span>
    <p>{message}</p>
  </div>
}
