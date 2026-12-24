import React from 'react';
import { AtlasLogo } from './AtlasLogo';

interface State {
  hasError: boolean;
  message: string;
}

export class BrandErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): State {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  render() {
    if (!this.state.hasError) return this.props.children;

    return (
      <div className="min-h-screen w-screen bg-[#061224] text-slate-100 flex flex-col items-center justify-center p-6 text-center">
        <div className="max-w-md w-full rounded-2xl border border-cyan-400/25 bg-[#0b1d36]/90 backdrop-blur-xl p-8 shadow-2xl">
          <div className="flex justify-center mb-4">
            <AtlasLogo size={56} />
          </div>
          <h1 className="text-xl font-extrabold tracking-[0.14em] uppercase">ATLAS</h1>
          <p className="text-[11px] font-mono tracking-[0.22em] text-sky-300/80 uppercase mt-1">
            Urban Autonomous Grid
          </p>
          <p className="text-sm text-slate-300 mt-4">
            The 3D Digital Twin encountered a temporary issue and paused safely.
          </p>
          <p className="text-[11px] font-mono text-slate-400 mt-2 break-words">
            {this.state.message}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="mt-6 px-5 py-2.5 rounded-full bg-[#2563eb] hover:bg-blue-600 text-white text-xs font-semibold transition shadow-lg"
          >
            Reload ATLAS
          </button>
        </div>
      </div>
    );
  }
}
