# ATLAS – URBAN AUTONOMOUS GRID

An interactive AI-powered 3D smart-city digital twin built with **React**, **TypeScript**, **Vite**, **Tailwind CSS**, **Three.js / React Three Fiber**, **Zustand**, **Recharts**, **Leaflet**, and a **Python FastAPI** intelligence backend.

> **DATA DISCLAIMER:**  
> **ATLAS IS A SMART-CITY DIGITAL TWIN SIMULATION. ALL INTERNAL CITY, TRAFFIC, ENERGY, SUBSCRIBER, EVENT, DRONE, EV CHARGING, SOLAR, FLOOD, AND FEDERATED LEARNING DATA IS SIMULATED AND FICTIONAL.**  
> Live external weather (`Open-Meteo`) and modeled air quality (`Open-Meteo Air Quality API`) are strictly separated from simulated 3D data and labeled individually.

---

## Core Capabilities (Steps 1–8)
- **Step 1 — 3D Smart City Foundation:** Four districts (`Zone A – Downtown Hub`, `Zone B – Greenview Residential`, `Zone C – Tech & Logistics`, `Zone D – Medical & Civic`), curved elevated **Flyover Skyway**, **ATLAS Main Hospital**, **Central Railway Station** with tracks & trains, Greenview Park fountain, and 7 smooth camera presets + Cinematic mode.
- **Step 2 — Command Center, PBR Graphics, Day/Night & Weather:** Continuous 24-hour `Auto / Day / Night` cycle, 5 weather modes (`Clear`, `Cloudy`, `Rain`, `Fog`, `Storm`), IBL glass reflections, wet road sheen, adaptive quality (`LOW/MEDIUM/HIGH/AUTO`), real measured FPS counter, notifications & Recharts analytics.
- **Step 3 — Traffic, Signals, Pedestrians & Trains:** 11 distinct procedural vehicle categories, right-hand connected lane graph, spacing/collision avoidance, safety-first `Adaptive / Fixed` signal controller (`J1–J4`, mandatory yellow + all-red clearance, countdowns, safe Force Green), Low/Normal/Rush density, toggleable congestion overlays, animated pedestrians obeying walk signals, and animated dual-train loops.
- **Step 4 — AI Intelligence, CCTV & Adaptive Control:** Live secondary 3D CCTV feeds (`CAM-J1..J4`) with `SIM-OBJECT TRACKING` boxes, Zone Telemetry panel, AI Adaptive Control countdown rings, floating interactive 3D labels, **Python FastAPI** backend with OLS linear forecasting, rule-based Incident Center, and grounded Assistant.
- **Step 5 — Interactive City, Emergency Events & Roadwork:** Hover/click building selection, **Ambulance Dispatch** with glowing 3D route, live ETA, safe Green Wave priority & Follow Camera, controlled **Accident Simulation** with smoke, **Grid Surge** with Hospital/Signal protection, deployable **Roadwork Crews (Zones A–C)**, 15 city layers, multi-event coordination, Event Log, and idempotent **Reset All**.
- **Step 6 — AI Assistant, Voice, Smart Grid, Federated AI & Privacy:** Voice input (`SpeechRecognition`) + speech output (`SpeechSynthesis`), safe natural-language command registry, **Smart Grid** transformer/meter monitoring & adaptive streetlights, real 4-zone **Federated AI** (`SGD + L2 Clip + CSPRNG Gaussian DP Noise + AES-256-GCM unique IVs + FedAvg`) with 3D packet visualization, server-side **RBAC (`Zone A–D / Central Admin`)**, locked cross-zone CCTV (`PRIVACY ENFORCED`), and **Privacy Audit Log**.
- **Step 7 — External Data, Live Map, Intro, Tour & Audio:** Free **Open-Meteo Weather & Air Quality**, **Leaflet + OpenStreetMap** live configurable map, Cinematic Intro with real milestone progress, **7-step Interactive Guided Tour** (`How to Use`) with optional `EN/HI` narration, procedural **Web Audio API** soundscape, and keyboard shortcuts (`Space`, `←`, `→`, `Esc`, `M`, `H`).
- **Step 8 — Visual Intelligence, Drones, EV/Solar, Flood, Copilot, What-If & Street View:** Autonomous patrol drones (`DRN-01..03`, accident response & follow cam), energy network conduits, **EV Charging Hubs**, **Solar Rooftops**, rain-driven **Flood Simulation**, local **English & Hinglish AI City Copilot**, isolated 30-minute **What-If Predictor**, role-aware **CSV Analytics Export**, **Walking & Vehicle Street View**, **WebGL fallback**, and Firebase Hosting prep.

---

## Tech Stack
- **Frontend:** React 18, TypeScript, Vite 5, Tailwind CSS 3, Three.js, `@react-three/fiber`, `@react-three/drei`, `@react-three/postprocessing`, Zustand, Recharts, Leaflet, Lucide React.
- **Backend:** Python 3.14, FastAPI, Uvicorn, Pydantic, WebSockets, `cryptography` (`AES-256-GCM`).

---

## Local Development

### Prerequisites
- Node.js 18+ & npm
- Python 3.10+ & pip

### 1. Frontend
```bash
npm install
npm run dev -- --port 5173 --host
```
Open: `http://localhost:5173/`

### 2. Backend (FastAPI)
```bash
pip install -r backend/requirements.txt
python -m uvicorn backend.app.main:app --host 0.0.0.0 --port 8000
```
API docs: `http://localhost:8000/docs`

---

## Environment Variables
- Frontend: `.env.example` (`VITE_API_BASE_URL`)
- Backend: `backend/.env.example` (`ATLAS_HOST`, `ATLAS_PORT`, `ATLAS_CORS_ORIGINS`, optional `OPENAI_API_KEY`, optional `TOMTOM_API_KEY` / `HERE_API_KEY`)

---

## Production Build & Firebase Hosting Prep
> **Note:** Firebase Hosting deploys the **static frontend (`dist/`) only**. Host the Python FastAPI backend separately (e.g., Cloud Run / Render / Fly.io) if you want live backend endpoints in production.

```bash
npm run build
firebase login
firebase use YOUR_FIREBASE_PROJECT_ID
firebase deploy --only hosting
```
*(No deployment is executed automatically.)*
