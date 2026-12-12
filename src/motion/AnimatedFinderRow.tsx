import { LazyMotion, MotionConfig, domAnimation } from 'motion/react';
import * as m from 'motion/react-m';
import type { ReactNode } from 'react';
import { useReducedMotionPreference } from './reducedMotion';

const finalState = { opacity: 1, y: 0 };
const ease = [0.2, 0.8, 0.2, 1] as const;

export function FinderMotionProvider({ children }: { children: ReactNode }) {
  return (
    <MotionConfig reducedMotion="user">
      <LazyMotion features={domAnimation} strict>{children}</LazyMotion>
    </MotionConfig>
  );
}

export function AnimatedFinderRow({ delay, className, children }: {
  delay: number;
  className: string;
  children: ReactNode;
}) {
  const reduced = useReducedMotionPreference();
  return (
    <m.li
      className={className}
      initial={reduced ? false : { opacity: 0, y: 8 }}
      animate={finalState}
      transition={reduced ? { duration: 0 } : { duration: 0.18, delay, ease }}
    >
      {children}
    </m.li>
  );
}
