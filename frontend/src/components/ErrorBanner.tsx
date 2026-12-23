import { RotateCw } from 'lucide-react';

interface ErrorBannerProps {
  message: string;
  onRetry?: () => void;
  retrying?: boolean;
  className?: string;
}

export function ErrorBanner({
  message,
  onRetry,
  retrying = false,
  className,
}: ErrorBannerProps) {
  return (
    <div
      className={className ? `home-error ${className}` : 'home-error'}
      role="alert"
    >
      <span className="home-error-text">{message}</span>
      {onRetry && (
        <button
          type="button"
          className="home-error-retry pressable"
          disabled={retrying}
          onClick={onRetry}
        >
          <RotateCw size={13} className={retrying ? 'spin' : undefined} aria-hidden="true" />
          <span>Retry</span>
        </button>
      )}
    </div>
  );
}
