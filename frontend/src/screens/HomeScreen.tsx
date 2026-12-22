import { motion } from 'framer-motion';
import { LogOut } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';
import type { AuthSession } from '../services/session';

interface HomeScreenProps {
  session: AuthSession;
  onSignOut: () => void;
}

export function HomeScreen({ session, onSignOut }: HomeScreenProps) {
  return (
    <motion.main
      className="home-shell"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FLUID_SPRING}
    >
      <h1 className="home-greeting">{session.name}</h1>
      <p className="home-meta">
        {session.email || session.phone || 'Signed in to Newton School'}
      </p>
      <button type="button" className="home-signout-btn pressable" onClick={onSignOut}>
        <LogOut size={15} />
        <span>Sign out</span>
      </button>
    </motion.main>
  );
}
