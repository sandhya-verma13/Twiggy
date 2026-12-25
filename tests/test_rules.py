import pytest
import time
from pydantic import ValidationError
from backend.core import Profile
from backend.commerce import safe, status, travel
from genie_agent.chat import amount
from scripts.seed import catalogue


def test_dataset():
    rs, ds = catalogue()
    assert len(ds) == 3000 and len(rs) == 120 and ds[0]["price_paise"] == 34300
    assert travel(dict(city="Delhi", lat=0, lng=0), dict(lat=0, lng=0)) == 0


def test_alias():
    p = Profile(
        city="Delhi", diet="Non-Veg", allergens=["nuts", "Eggs", "milk", "SOYA"]
    )
    assert p.allergens == ["dairy", "egg", "peanut", "soy", "tree_nut"]
    with pytest.raises(ValidationError):
        Profile(city="Delhi", diet="vegan", allergens=["unknown"])
    assert not safe(
        p.model_dump(), dict(veg_type="egg", allergens=[], name="fried rice")
    )
    assert not safe(
        dict(diet="jain", allergens=[]), dict(veg_type="egg", jain_friendly=True)
    )


@pytest.mark.parametrize(
    "text,value",
    [("under ₹300", 299), ("within INR 2,000", 2000), ("budget of 500", 500)],
)
def test_cap(text, value):
    assert amount(text) == value


@pytest.mark.parametrize(
    "age,label",
    [
        (0, "PLACED"),
        (10, "ACCEPTED"),
        (25, "PREPARING"),
        (60, "OUT_FOR_DELIVERY"),
        (120, "DELIVERED"),
    ],
)
def test_timeline(age, label):
    assert (
        status(
            dict(
                status="PLACED",
                created=time.time() - age,
                order_id="a",
                city="Delhi",
                address="",
                items=[],
                total_paise=0,
                eta_minutes=1,
                version=1,
                budget_inr=None,
            )
        ).status
        == label
    )
