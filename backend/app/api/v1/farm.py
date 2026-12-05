"""Farmer-owned farm profile/history endpoints, admin cross-farmer tables and the dashboard overview."""
from typing import Literal

from fastapi import APIRouter, Depends, Query, status

from app.api.v1.user_plans import check_origin
from app.models.farm import (AdminCropRecord, AdminFarmer, AdminLivestockRecord, CropRecord, CropRecordInput,
                             DashboardOverview, FarmLocationUpdate, FarmProfile, LivestockRecord, LivestockRecordInput,
                             Plot, PlotInput, RecordPage, SeasonOptions)
from app.models.user_plans import Account
from app.services import dashboard, farm_records
from app.services.accounts import current_admin, current_user
from app.services.farm_records import record_filters

router = APIRouter(tags=["farm records"])
write = [Depends(check_origin)]
Order = Literal["asc", "desc"]


@router.get("/farm/profile", response_model=FarmProfile)
def profile(account: Account = Depends(current_user)) -> FarmProfile:
    return farm_records.get_profile(account.id)


@router.put("/farm/location", response_model=FarmProfile, dependencies=write)
def location(data: FarmLocationUpdate, account: Account = Depends(current_user)) -> FarmProfile:
    return farm_records.save_location(account.id, data)


@router.get("/farm/options", response_model=SeasonOptions)
def options(_: Account = Depends(current_user)) -> SeasonOptions:
    return farm_records.options()


@router.get("/farm/plots", response_model=list[Plot])
def plots(account: Account = Depends(current_user)) -> list[Plot]:
    return farm_records.list_plots(account.id)


@router.post("/farm/plots", response_model=Plot, status_code=status.HTTP_201_CREATED, dependencies=write)
def add_plot(data: PlotInput, account: Account = Depends(current_user)) -> Plot:
    return farm_records.save_plot(account.id, data)


@router.put("/farm/plots/{plot_id}", response_model=Plot, dependencies=write)
def edit_plot(plot_id: int, data: PlotInput, account: Account = Depends(current_user)) -> Plot:
    return farm_records.save_plot(account.id, data, plot_id)


@router.delete("/farm/plots/{plot_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=write)
def remove_plot(plot_id: int, account: Account = Depends(current_user)) -> None:
    farm_records.delete_row("farm_plots", account.id, plot_id, "Plot")


@router.get("/farm/crops", response_model=RecordPage[CropRecord])
def crops(season_label: str | None = None, season_year: int | None = None, crop: str | None = None,
          sort: str = "season", order: Order = "desc", limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
          account: Account = Depends(current_user)) -> RecordPage:
    filters = record_filters(user_id=account.id, season_label=season_label, season_year=season_year, name_column="r.crop", name=crop)
    return farm_records.list_crops(filters, sort, order, limit, offset)


@router.post("/farm/crops", response_model=CropRecord, status_code=status.HTTP_201_CREATED, dependencies=write)
def add_crop(data: CropRecordInput, account: Account = Depends(current_user)) -> CropRecord:
    return farm_records.save_crop(account.id, data)


@router.put("/farm/crops/{record_id}", response_model=CropRecord, dependencies=write)
def edit_crop(record_id: int, data: CropRecordInput, account: Account = Depends(current_user)) -> CropRecord:
    return farm_records.save_crop(account.id, data, record_id)


@router.delete("/farm/crops/{record_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=write)
def remove_crop(record_id: int, account: Account = Depends(current_user)) -> None:
    farm_records.delete_row("farm_crop_records", account.id, record_id, "Crop record")


@router.get("/farm/livestock", response_model=RecordPage[LivestockRecord])
def livestock(season_label: str | None = None, season_year: int | None = None, species: str | None = None,
              sort: str = "season", order: Order = "desc", limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
              account: Account = Depends(current_user)) -> RecordPage:
    filters = record_filters(user_id=account.id, season_label=season_label, season_year=season_year, name_column="r.species", name=species)
    return farm_records.list_livestock(filters, sort, order, limit, offset)


@router.post("/farm/livestock", response_model=LivestockRecord, status_code=status.HTTP_201_CREATED, dependencies=write)
def add_livestock(data: LivestockRecordInput, account: Account = Depends(current_user)) -> LivestockRecord:
    return farm_records.save_livestock(account.id, data)


@router.put("/farm/livestock/{record_id}", response_model=LivestockRecord, dependencies=write)
def edit_livestock(record_id: int, data: LivestockRecordInput, account: Account = Depends(current_user)) -> LivestockRecord:
    return farm_records.save_livestock(account.id, data, record_id)


@router.delete("/farm/livestock/{record_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=write)
def remove_livestock(record_id: int, account: Account = Depends(current_user)) -> None:
    farm_records.delete_row("farm_livestock_records", account.id, record_id, "Livestock record")


# ---- Admin: all farmers --------------------------------------------------------

@router.get("/admin/farm-records/crops", response_model=RecordPage[AdminCropRecord])
def admin_crops(season_label: str | None = None, season_year: int | None = None, county: str | None = None,
                crop: str | None = None, farmer: str | None = None, sort: str = "season", order: Order = "desc",
                limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
                _: Account = Depends(current_admin)) -> RecordPage:
    filters = record_filters(season_label=season_label, season_year=season_year, county=county, farmer=farmer,
                             name_column="r.crop", name=crop)
    return farm_records.list_crops(filters, sort, order, limit, offset, admin=True)


@router.get("/admin/farm-records/livestock", response_model=RecordPage[AdminLivestockRecord])
def admin_livestock(season_label: str | None = None, season_year: int | None = None, county: str | None = None,
                    species: str | None = None, farmer: str | None = None, sort: str = "season", order: Order = "desc",
                    limit: int = Query(100, ge=1, le=500), offset: int = Query(0, ge=0),
                    _: Account = Depends(current_admin)) -> RecordPage:
    filters = record_filters(season_label=season_label, season_year=season_year, county=county, farmer=farmer,
                             name_column="r.species", name=species)
    return farm_records.list_livestock(filters, sort, order, limit, offset, admin=True)


@router.get("/admin/farm-records/farmers", response_model=list[AdminFarmer])
def admin_farmers(county: str | None = None, farmer: str | None = None,
                  _: Account = Depends(current_admin)) -> list[AdminFarmer]:
    return farm_records.list_farmers(county, farmer)


@router.get("/dashboard/overview", response_model=DashboardOverview)
def overview(season_label: str | None = None, season_year: int | None = Query(None, ge=1950, le=2100),
             county: str | None = None, account: Account = Depends(current_user)) -> DashboardOverview:
    return dashboard.overview(account, season_label, season_year, county)
