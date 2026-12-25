from __future__ import annotations

from typing import Literal, Optional
from pydantic import BaseModel, Field, model_validator


VoiceType = Literal["soprano", "mezzo", "contralto", "tenor", "baritono", "baixo", "custom"]
InstrumentType = Literal["guitar", "keyboard", "bass", "ukulele"]


class VocalProfileUpsert(BaseModel):
    display_name: str = Field(min_length=1, max_length=100)
    voice_type: VoiceType = "custom"
    min_midi: int = Field(ge=24, le=96)
    max_midi: int = Field(ge=24, le=96)
    comfort_min_midi: int = Field(ge=24, le=96)
    comfort_max_midi: int = Field(ge=24, le=96)
    preferred_instrument: InstrumentType = "guitar"

    @model_validator(mode="after")
    def validate_ranges(self) -> "VocalProfileUpsert":
        if self.min_midi >= self.max_midi:
            raise ValueError("min_midi deve ser menor que max_midi")
        if self.comfort_min_midi < self.min_midi or self.comfort_max_midi > self.max_midi:
            raise ValueError("Faixa de conforto deve estar dentro da extensão absoluta")
        if self.comfort_min_midi >= self.comfort_max_midi:
            raise ValueError("comfort_min_midi deve ser menor que comfort_max_midi")
        return self


class YoutubeAnalysisRequest(BaseModel):
    youtube_url: str = Field(min_length=10, max_length=500)
    preferred_instrument: InstrumentType = "guitar"
    allow_capo: bool = True


class AnalysisPatchRequest(BaseModel):
    custom_key: Optional[str] = Field(default=None, max_length=6)
    cifraclub_url_override: Optional[str] = Field(default=None, max_length=500)
    preferred_instrument: Optional[InstrumentType] = None
    allow_capo: bool = True


class CapoSuggestion(BaseModel):
    fret: int
    chord_shape: str
    reason: str


class DangerZone(BaseModel):
    start_sec: float
    end_sec: float
    peak_midi: int
    peak_note: str
    type: str


class RecommendationOut(BaseModel):
    recommended_key: str
    semitone_shift: int
    comfort_score: Optional[int] = None
    capo_suggestion: Optional[CapoSuggestion] = None
    danger_zones: list[DangerZone] = []
    cifraclub_url: Optional[str] = None
    whatsapp_share_text: str


class RoomCreateRequest(BaseModel):
    name: str = Field(min_length=1, max_length=120)


class RoomItemAddRequest(BaseModel):
    analysis_id: str
    notes: Optional[str] = Field(default=None, max_length=300)


class RoomActiveItemPatch(BaseModel):
    active_item_id: str
    override_key: Optional[str] = Field(default=None, max_length=6)
