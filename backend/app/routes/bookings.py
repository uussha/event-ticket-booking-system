from fastapi import APIRouter, Depends, HTTPException

from ..security import require_user


router = APIRouter(tags=["bookings"], dependencies=[Depends(require_user)])


@router.post("/api/events/{event_id}/book", status_code=501)
@router.get("/api/bookings/me", status_code=501)
@router.post("/api/bookings/{booking_id}/cancel", status_code=501)
def not_implemented() -> None:
    raise HTTPException(status_code=501, detail="Not implemented")
