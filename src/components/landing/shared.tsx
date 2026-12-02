import { motion, useReducedMotion } from 'framer-motion'
import type { ReactNode } from 'react'

/** Page width and side padding shared by every landing section: 1240px of content plus 32px each side. */
export const container = 'mx-auto w-full max-w-[1304px] px-8'

/** Coral pill button on midnight. Text is midnight: white on coral fails contrast. */
export const coralButton =
  'inline-flex items-center justify-center rounded-full bg-coral font-semibold text-midnight transition-opacity hover:opacity-85 focus-ring-dark'

/** Short fade and slide-up. On mount when `immediate`, otherwise when scrolled into view. Off under reduced motion. */
export function Reveal({
  children,
  className = '',
  immediate = false,
  delay = 0,
}: {
  children: ReactNode
  className?: string
  immediate?: boolean
  delay?: number
}) {
  const reduce = useReducedMotion()
  if (reduce) return <div className={className}>{children}</div>
  const shown = { opacity: 1, y: 0 }
  return (
    <motion.div
      className={className}
      initial={{ opacity: 0, y: 16 }}
      {...(immediate ? { animate: shown } : { whileInView: shown, viewport: { once: true, amount: 0.15 } })}
      transition={{ duration: 0.5, ease: 'easeOut', delay }}
    >
      {children}
    </motion.div>
  )
}
