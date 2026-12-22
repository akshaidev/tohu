import { motion } from 'framer-motion';
import { FLUID_SPRING } from '../configuration/motion';
import type { DegreeBatch } from '../services/semester';
import type { AuthSession } from '../services/session';

interface HomeScreenProps {
  session: AuthSession;
  activeBatch: DegreeBatch | null;
  batchError: string | null;
}

export function HomeScreen({ session, activeBatch, batchError }: HomeScreenProps) {
  return (
    <motion.main
      className="home-shell"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FLUID_SPRING}
    >
      <div className="home-identity">
        <h1 className="home-greeting">{session.name}</h1>
        <p className="home-meta">
          {activeBatch ? activeBatch.fullLabel : session.email || session.phone || ''}
        </p>
      </div>

      {batchError && (
        <div className="home-error" role="alert">
          {batchError}
        </div>
      )}
    </motion.main>
  );
}
