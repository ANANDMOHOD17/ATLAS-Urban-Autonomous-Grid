import React, { useEffect } from 'react';
import { clearBuildingColliders } from './CityConfig';
import { RoadNetwork } from './roads/RoadNetwork';
import { StreetDetails } from './roads/StreetDetails';
import { FlyoverSkyway } from './roads/FlyoverSkyway';
import { CircularLoopSkyway } from './roads/CircularLoopSkyway';
import { DowntownDistrict } from './districts/DowntownDistrict';
import { GreenviewDistrict } from './districts/GreenviewDistrict';
import { TechLogisticsDistrict } from './districts/TechLogisticsDistrict';
import { MedicalCivicDistrict } from './districts/MedicalCivicDistrict';
import { CentralRailwayStation } from '../railway/CentralRailwayStation';
import { CityVegetation } from '../vegetation/CityVegetation';
import { FountainParticles } from '../environment/water/FountainParticles';
import { TrafficManager } from './traffic/TrafficManager';
import { LiveTrafficSignals } from './traffic/LiveTrafficSignals';
import { PedestrianManager } from './pedestrians/PedestrianManager';
import { Step5EventsLayer } from './events/Step5EventsLayer';
import { CityNightLights } from './lighting/CityNightLights';

export const CityGenerator: React.FC = () => {
  useEffect(() => {
    return () => {
      clearBuildingColliders();
    };
  }, []);

  return (
    <group name="atlas-metropolis">
      <RoadNetwork />
      <StreetDetails />
      <FlyoverSkyway />
      <CircularLoopSkyway />
      <CentralRailwayStation />
      <LiveTrafficSignals />
      <DowntownDistrict />
      <GreenviewDistrict />
      <TechLogisticsDistrict />
      <MedicalCivicDistrict />
      <CityVegetation />
      <FountainParticles />
      <TrafficManager />
      <PedestrianManager />
      <Step5EventsLayer />
      <CityNightLights />
    </group>
  );
};
