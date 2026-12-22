"""Tests del filtro del bloque ```itinerario``` y de su normalización."""

import json

from app.itinerary import ItineraryFilter, normalize_itinerary

SAMPLE = {
    "id": "Ruta de Prueba",
    "title": "Ruta de prueba",
    "subtitle": "Un día por Lima",
    "budget": "≈ S/ 100",
    "tags": ["A pie", "Gastronomía"],
    "intro": "Intro.",
    "days": [
        {
            "title": "Día uno",
            "summary": "Resumen.",
            "places": [
                {
                    "name": "Mercado de Surquillo",
                    "category": "inventada",
                    "description": "Rico.",
                    "tip": "Ve temprano.",
                    "time": "08:30",
                    "duration": "45 min",
                    "cost": "barato",
                    "lat": 0,
                    "lng": 0,
                },
                {
                    "name": "Parque del Amor",
                    "category": "walk",
                    "cost": "Gratis",
                    "lat": -12.12,
                    "lng": -77.03,
                },
            ],
        }
    ],
}


def test_filter_extracts_itinerary_block_from_text():
    block = "```itinerario\n" + json.dumps(SAMPLE) + "\n```"
    f = ItineraryFilter()
    events = f.feed("Te armo la ruta. " + block + " Listo.")
    events += f.finish()
    kinds = [kind for kind, _ in events]
    assert "itinerary" in kinds
    text = "".join(str(payload) for kind, payload in events if kind == "text")
    assert "Te armo la ruta." in text
    assert "Listo." in text
    assert '"days"' not in text
    assert f.itineraries_emitted == 1


def test_filter_handles_block_split_across_chunks():
    block = "```itinerario\n" + json.dumps(SAMPLE) + "\n```"
    f = ItineraryFilter()
    events = []
    for i in range(0, len(block), 7):
        events += f.feed(block[i : i + 7])
    events += f.finish()
    itineraries = [payload for kind, payload in events if kind == "itinerary"]
    assert len(itineraries) == 1
    assert itineraries[0]["title"] == "Ruta de prueba"


def test_normalize_itinerary_cleans_categories_costs_and_coords():
    out = normalize_itinerary(SAMPLE)
    assert out is not None
    assert out["id"] == "ruta-de-prueba"
    assert out["city"] == "Lima"
    places = out["days"][0]["places"]
    assert [p["id"] for p in places] == ["p1-1", "p1-2"]
    # categoría desconocida -> walk, coste desconocido -> "$"
    assert places[0]["category"] == "walk"
    assert places[0]["cost"] == "$"
    # coordenadas fuera de Lima -> centro de Lima
    assert places[0]["lat"] == -12.0464
    assert places[0]["lng"] == -77.0299
    assert places[1]["cost"] == "Gratis"
    assert places[1]["lat"] == -12.12


def test_normalize_itinerary_rejects_invalid():
    assert normalize_itinerary({"title": "x", "days": []}) is None
    assert normalize_itinerary({"title": "x", "days": [{"places": [{"name": ""}]}]}) is None


def test_filter_discards_invalid_itinerary_block():
    """Un bloque ```itinerario``` con JSON roto se descarta (no se muestra como texto)."""
    f = ItineraryFilter()
    events = f.feed("Intro.\n```itinerario\n{no es json}\n```\nFin.") + f.finish()
    text = "".join(str(p) for k, p in events if k == "text")
    assert "no es json" not in text
    assert "Intro." in text and "Fin." in text
    assert f.itineraries_discarded == 1
    assert f.itineraries_emitted == 0
