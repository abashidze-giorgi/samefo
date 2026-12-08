import React from 'react';

interface State {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  State
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'მოულოდნელი შეცდომა აპლიკაციაში.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught:', error);
  }

  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen bg-[#1B241E] text-[#F2E9D8] flex items-center justify-center p-6">
          <div className="max-w-lg w-full bg-[#24201B] border border-[#DAC8A8]/20 rounded-lg p-6 space-y-4">
            <h1 className="font-display text-xl font-bold text-[#F2E9D8]">
              დაფიქსირდა სისტემური შეცდომა
            </h1>
            <p className="text-sm text-[#B8AA92] break-words">
              {this.state.message}
            </p>
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="px-4 py-2 text-sm font-semibold bg-[#9E2A2B] hover:bg-[#B23334] text-[#F2E9D8] rounded transition-colors cursor-pointer"
            >
              გვერდის განახლება
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}
