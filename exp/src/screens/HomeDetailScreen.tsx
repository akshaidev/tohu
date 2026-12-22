import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import { FLUID_SPRING } from '../configuration/motion';
import { MetricDetailPanel } from '../components/portal/MetricDetailPanel';
import { PERFORMANCE_METRICS, type HomeMetricSectionId } from '../data/portalData';

interface HomeDetailScreenProps {
  section: HomeMetricSectionId;
  onBack: () => void;
}

export function HomeDetailScreen({ section, onBack }: HomeDetailScreenProps) {
  const metric = PERFORMANCE_METRICS[section];

  return (
    <motion.main
      className="portal-viewport portal-scroll"
      initial={{ opacity: 0, y: 10 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: -6 }}
      transition={FLUID_SPRING}
    >
      <div className="portal-container" style={{ gap: '1.65rem' }}>
        <button type="button" className="portal-back-btn" onClick={onBack}>
          <ArrowLeft size={15} />
          <span>Back to Home</span>
        </button>

        <header className="portal-hero" style={{ paddingBottom: '1.4rem' }}>
          <span className="portal-eyebrow">HOME / {section.toUpperCase()}</span>
          <h1 className="portal-hero-name" style={{ fontSize: 'clamp(2.2rem, 4.4vw, 3.1rem)' }}>
            {metric.label}
          </h1>
        </header>

        <MetricDetailPanel key={section} section={section} />
      </div>
    </motion.main>
  );
}
