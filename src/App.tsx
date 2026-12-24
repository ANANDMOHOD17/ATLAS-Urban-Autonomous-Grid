import React from 'react';
import { CityScene } from './scene/CityScene';
import { AtlasLayout } from './components/atlas/AtlasLayout';
import { BrandErrorBoundary } from './components/atlas/BrandErrorBoundary';
import { useBackendAutoConnect } from './services/backendConnector';

export function App() {
  useBackendAutoConnect();

  return (
    <BrandErrorBoundary>
      <main className="w-screen h-screen relative overflow-hidden">
        <AtlasLayout>
          <CityScene />
        </AtlasLayout>
      </main>
    </BrandErrorBoundary>
  );
}

export default App;
