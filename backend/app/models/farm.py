"""Typed contract for farmer-reported farm profiles, history tables and the dashboard."""
from datetime import date
from typing import Generic, Literal, TypeVar

from pydantic import BaseModel, Field, field_validator, model_validator

T = TypeVar('T')
LandUnit = Literal['acres', 'hectares']
Tenure = Literal['owned', 'leased', 'family', 'communal', 'other']
EVIDENCE_NOTE = 'Farmer-reported records. Not verified by an extension officer or official census.'


def _clean(value: str | None) -> str | None:
    if value is None:
        return None
    return ' '.join(value.split()) or None


def _label(value: str) -> str:
    """Normalise free text so 'maize ' and 'Maize' aggregate together."""
    value = ' '.join(value.split())
    if not value:
        raise ValueError('This field is required')
    return value[0].upper() + value[1:].lower()


class SeasonFields(BaseModel):
    season_label: str = Field(min_length=1, max_length=60)
    season_year: int = Field(ge=1950, le=2100)

    @field_validator('season_label')
    @classmethod
    def season(cls, value: str) -> str:
        return _label(value)

    @field_validator('season_year')
    @classmethod
    def year(cls, value: int) -> int:
        if value > date.today().year + 1:
            raise ValueError('Season year cannot be more than one year ahead')
        return value


# ---- Profile location -------------------------------------------------------

class FarmLocationUpdate(BaseModel):
    county: str | None = Field(default=None, max_length=100)
    area: str | None = Field(default=None, max_length=100)
    location_source: Literal['manual', 'gps'] | None = None
    latitude: float | None = Field(default=None, ge=-90, le=90)
    longitude: float | None = Field(default=None, ge=-180, le=180)
    accuracy_m: float | None = Field(default=None, ge=0, le=100000)
    share_coordinates: bool = False

    @field_validator('county', 'area')
    @classmethod
    def clean_text(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode='after')
    def coordinates_pair(self):
        if (self.latitude is None) != (self.longitude is None):
            raise ValueError('Provide both latitude and longitude, or neither')
        if self.latitude is None:
            self.location_source = None if not (self.county or self.area) else 'manual'
            self.accuracy_m = None
            self.share_coordinates = False
        elif self.location_source is None:
            raise ValueError('Say whether coordinates came from GPS or were entered manually')
        if self.location_source == 'manual':
            self.accuracy_m = None
        return self


class FarmProfile(BaseModel):
    user_id: int
    name: str
    county: str | None
    area: str | None
    location_source: Literal['manual', 'gps'] | None
    latitude: float | None
    longitude: float | None
    accuracy_m: float | None
    share_coordinates: bool
    location_updated_at: str | None
    total_land_acres: float
    plot_count: int
    crop_record_count: int
    livestock_record_count: int
    evidence_status: Literal['farmer_reported'] = 'farmer_reported'
    note: str = EVIDENCE_NOTE


# ---- Plots ------------------------------------------------------------------

class PlotInput(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    size: float = Field(gt=0, le=100000)
    unit: LandUnit
    tenure: Tenure | None = None
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator('name')
    @classmethod
    def name_required(cls, value: str) -> str:
        value = _clean(value)
        if not value:
            raise ValueError('Enter a plot name')
        return value

    @field_validator('notes')
    @classmethod
    def clean_notes(cls, value: str | None) -> str | None:
        return _clean(value)


class Plot(PlotInput):
    id: int
    size_acres: float
    created_at: str
    updated_at: str


# ---- Crop and livestock history ---------------------------------------------

class CropRecordInput(SeasonFields):
    crop: str = Field(min_length=1, max_length=60)
    variety: str | None = Field(default=None, max_length=80)
    plot_id: int | None = Field(default=None, gt=0)
    planted_on: date | None = None
    area_planted: float | None = Field(default=None, gt=0, le=100000)
    area_unit: LandUnit | None = None
    harvest_quantity: float | None = Field(default=None, ge=0, le=10_000_000)
    harvest_unit: str | None = Field(default=None, max_length=30)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator('crop')
    @classmethod
    def crop_name(cls, value: str) -> str:
        return _label(value)

    @field_validator('variety', 'harvest_unit', 'notes')
    @classmethod
    def clean_text(cls, value: str | None) -> str | None:
        return _clean(value)

    @model_validator(mode='after')
    def units(self):
        if self.area_planted is not None and self.area_unit is None:
            raise ValueError('Choose acres or hectares for the planted area')
        if self.area_planted is None:
            self.area_unit = None
        if self.harvest_quantity is not None and not self.harvest_unit:
            raise ValueError('Enter a unit for the harvest, such as kg or 90 kg bags')
        if self.harvest_quantity is None:
            self.harvest_unit = None
        return self


class CropRecord(CropRecordInput):
    id: int
    plot_name: str | None
    area_acres: float | None
    created_at: str
    updated_at: str


class LivestockRecordInput(SeasonFields):
    species: str = Field(min_length=1, max_length=40)
    breed: str | None = Field(default=None, max_length=80)
    head_count: int = Field(ge=0, le=1_000_000)
    purpose: str | None = Field(default=None, max_length=60)
    notes: str | None = Field(default=None, max_length=1000)

    @field_validator('species')
    @classmethod
    def species_name(cls, value: str) -> str:
        return _label(value)

    @field_validator('breed', 'purpose', 'notes')
    @classmethod
    def clean_text(cls, value: str | None) -> str | None:
        return _clean(value)


class LivestockRecord(LivestockRecordInput):
    id: int
    created_at: str
    updated_at: str


class FarmerRef(BaseModel):
    user_id: int
    farmer: str
    county: str | None
    area: str | None


class AdminCropRecord(CropRecord, FarmerRef):
    pass


class AdminLivestockRecord(LivestockRecord, FarmerRef):
    pass


class AdminFarmer(FarmerRef):
    email: str
    location_source: Literal['manual', 'gps'] | None
    coordinates: tuple[float, float] | None
    coordinates_shared: bool
    total_land_acres: float
    plot_count: int
    crop_record_count: int
    livestock_record_count: int
    total_head: int
    last_season: str | None


class RecordPage(BaseModel, Generic[T]):
    items: list[T]
    total: int
    evidence_status: Literal['farmer_reported'] = 'farmer_reported'
    note: str = EVIDENCE_NOTE


class SeasonOptions(BaseModel):
    """Suggestions only. Farmers may type any local season name."""
    labels: list[str]
    years: list[int]
    crops: list[str]
    species: list[str]
    counties: list[str]


# ---- Dashboard ----------------------------------------------------------------

class CountItem(BaseModel):
    label: str
    value: float
    records: int | None = None


class SeasonTrend(BaseModel):
    season: str
    season_year: int
    season_label: str
    crop_records: int
    planted_acres: float
    head_count: int


class DashboardFilters(BaseModel):
    season_label: str | None
    season_year: int | None
    county: str | None


class DashboardTotals(BaseModel):
    farmers_reporting: int
    crop_records: int
    distinct_crops: int
    planted_acres: float
    land_acres: float
    livestock_head: int
    disease_cases: int
    disease_cases_pending: int
    animal_cases: int
    saved_plans: int
    users: int | None = None
    admins: int | None = None


class MyFarmSummary(BaseModel):
    land_acres: float
    plots: int
    crop_records: int
    livestock_head: int
    disease_cases: int
    animal_cases: int
    saved_plans: int
    county: str | None
    area: str | None
    location_source: Literal['manual', 'gps'] | None


class DashboardOverview(BaseModel):
    scope: Literal['admin', 'user']
    filters: DashboardFilters
    totals: DashboardTotals
    mine: MyFarmSummary
    crops: list[CountItem]
    livestock: list[CountItem]
    seasons: list[SeasonTrend]
    reviewed_diseases: list[CountItem]
    disease_status: list[CountItem]
    counties: list[CountItem] | None = None
    evidence: list[str]
