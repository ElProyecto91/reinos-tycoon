import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from finpipe import assemble, data, scriptgen  # noqa: E402
from finpipe.facts import compute_facts, years_allowed  # noqa: E402
from finpipe.numcheck import unmatched_numbers  # noqa: E402
from finpipe.util import fmt_es  # noqa: E402

SPEC = {"id": "infl", "provider": "worldbank", "indicator": "FP.CPI.TOTL.ZG", "country": "ES",
        "start": 2019, "end": 2024, "label": "Inflación", "unit": "%", "kind": "inflation_pct"}


def _ctx():
    s = data.fetch(SPEC, sample=True)
    return s, compute_facts([s]), years_allowed([s])


def test_fmt_es():
    assert fmt_es(8.34, 1) == "8,3"
    assert fmt_es(1234.5, 1) == "1.234,5"


def test_worldbank_parser_filters_nulls_and_sorts():
    payload = [{}, [{"date": "2022", "value": 8.3}, {"date": "2021", "value": None},
                    {"date": "2020", "value": -0.3}, {"date": "2010", "value": 1.0}]]
    assert data.parse_worldbank(payload, {"start": 2019, "end": 2024}) == [(2020, -0.3), (2022, 8.3)]


def test_frankfurter_parser():
    payload = {"rates": {"2020-01-10": {"USD": 1.11}, "2020-01-03": {"USD": 1.12}}}
    assert data.parse_frankfurter(payload, {"to": "USD"}) == [("2020-01-03", 1.12), ("2020-01-10", 1.11)]


def test_facts_inflation():
    _, facts, _ = _ctx()
    assert facts["infl_max"].text == "8,3 %"
    assert round(facts["infl_power_1000"].value) == 845
    assert facts["infl_lost_1000"].text == "155 €"


def test_numcheck_accepts_backed_and_rejects_invented():
    _, facts, years = _ctx()
    assert unmatched_numbers("En 2022 llegó al 8,3 % y 1.000 € valen 845 €. Tres cosas, 2 ideas.", facts, years) == []
    assert unmatched_numbers("La inflación fue del 9,1 % en 2022", facts, years) == ["9,1"]
    assert unmatched_numbers("Un 2.500 € de ahorro", facts, years) == ["2.500"]
    assert unmatched_numbers("En 2031 será peor", facts, years) == ["2031"]


def test_demo_script_is_valid():
    s, facts, years = _ctx()
    script = json.loads((Path(__file__).resolve().parents[1] / "scripts/inflacion_espana.json").read_text())
    assert scriptgen.validate_script(script, {s.id}, facts, years) == []


def test_validate_catches_forbidden_and_bad_refs():
    s, facts, years = _ctx()
    script = json.loads((Path(__file__).resolve().parents[1] / "scripts/inflacion_espana.json").read_text())
    script["scenes"][1]["narration"] += " Compra ya oro, está garantizado."
    script["scenes"][2]["series"] = "nope"
    script["scenes"][3]["fact"] = "nope"
    errs = " ".join(scriptgen.validate_script(script, {s.id}, facts, years))
    assert "frase prohibida" in errs and "serie desconocida" in errs and "cifra desconocida" in errs


def test_captions_no_orphans_and_cover_duration():
    text = "En 2020 los precios incluso bajaron un 0,3 %. Después la inflación se disparó hasta el 8,3 % en 2022, y desde entonces se ha ido moderando."
    chunks = assemble.chunk_narration(text)
    assert all(len(c.split()) >= 3 for c in chunks)
    cues = assemble.timed_cues([(text, 10.0), ("Otra escena corta de prueba.", 2.0)])
    assert abs(cues[len(chunks) - 1][1] - 10.0) < 1e-6
    assert cues[len(chunks)][0] >= 10.0 + 0.45 - 1e-6
