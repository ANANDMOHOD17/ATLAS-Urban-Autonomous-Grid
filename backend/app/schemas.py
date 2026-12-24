from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field

SignalColor = Literal["green", "yellow", "red"]
CongestionLevel = Literal["low", "moderate", "heavy"]
Severity = Literal["critical", "high", "medium", "low"]
IncidentStatus = Literal["active", "acknowledged", "resolved"]


class JunctionSnapshot(BaseModel):
    id: str
    label: str
    phase: str
    nsState: SignalColor
    ewState: SignalColor
    countdown: int
    queueNS: int
    queueEW: int
    adaptiveGreenNS: int
    adaptiveGreenEW: int
    congestion: CongestionLevel
    manualOverrideActive: bool = False
    priorityActive: bool = False


class SimulationSnapshot(BaseModel):
    timestamp: float = Field(default=0)
    totalActiveVehicles: int = 0
    averageSpeedKmh: float = 0
    totalQueuedVehicles: int = 0
    overallCongestion: CongestionLevel = "low"
    densityLevel: str = "normal"
    signalMode: str = "adaptive"
    cityTimeHours: float = 21.5
    weatherMode: str = "clear"
    emergencyActiveCount: int = 0
    pedestrianCount: int = 0
    trainStatus: str = "Boarding"
    junctions: Dict[str, JunctionSnapshot] = Field(default_factory=dict)


class IncidentRecord(BaseModel):
    id: str
    category: str
    severity: Severity
    zone: str
    location: str
    timestamp: str
    description: str
    dataSource: str
    recommendedResponse: str
    status: IncidentStatus = "active"


class AssistantQuery(BaseModel):
    question: str = Field(..., min_length=1, max_length=500)


class AssistantResponse(BaseModel):
    answer: str
    mode: Literal["rule-based", "llm"]
    groundedSources: List[str]
    timestamp: str
