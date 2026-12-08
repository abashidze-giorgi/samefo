import React from 'react';
import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/usePWAInstall.ts';

export const OfflineIndicator: React.FC = () => {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-[#24201B]/95 border border-[#C89B3C]/55 px-3.5 py-2 text-xs font-medium text-[#F2E9D8] shadow-lg"
    >
      <WifiOff className="w-3.5 h-3.5 text-[#C89B3C] shrink-0" />
      <span>ოფლაინ რეჟიმი — გამოიყენება ლოკალური ქეში</span>
    </div>
  );
};
