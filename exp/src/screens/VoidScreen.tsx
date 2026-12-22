import { motion } from 'framer-motion';
import { Orbit } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';

export function VoidScreen() {
  return (
    <motion.main
      className="void-shell"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      transition={FLUID_SPRING}
    >
      <div className="void-center">
        <div className="void-emblem" aria-hidden="true">
          <Orbit size={28} strokeWidth={1.5} />
        </div>
        <h1 className="void-title">Void</h1>
        <p className="void-caption">Reserved for future development</p>
      </div>
    </motion.main>
  );
}
