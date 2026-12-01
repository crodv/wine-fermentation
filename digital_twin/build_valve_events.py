"""Extrae los cambios de estado de las válvulas para el gemelo digital hidráulico.

Lee los registros de temperatura de la GUI (columnas ``cold`` y ``hot`` por
fermentador, cada ~3 s) sin modificarlos y guarda solo las transiciones en
``digital_twin/data/valvulas.js`` como un objeto global de JavaScript, para que
la página funcione abriéndola directamente desde el disco.

Uso:
    python digital_twin/build_valve_events.py
"""
from __future__ import annotations

import json
from pathlib import Path

import pandas as pd

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "digital_twin" / "data" / "valvulas.js"

DATASETS = {
    "lab022_024": {
        "label": "LAB022–024 (F1→LAB022, F2→LAB023, F3→LAB024)",
        "path": ROOT / "data/original/natural/lab022_024/backup_global_temperatura.csv",
        "marks": [["2026-11-04 17:15:00", "Inoculación"]],
    },
    "lab019_021": {
        "label": "LAB019–021",
        "path": ROOT / "data/original/natural/lab019_021/backup_global_temperatura_completo.csv",
        "marks": [],
    },
}
REACTORS = ["F1", "F2", "F3"]
GAP_S = 60  # huecos de registro mayores que esto se informan aparte


def extract(path: Path) -> dict:
    frame = pd.read_csv(path, usecols=["timestamp", "fermentador", "cold", "hot"])
    frame["timestamp"] = pd.to_datetime(frame["timestamp"], errors="coerce")
    bad = (frame["timestamp"].isna() | ~frame["fermentador"].isin(REACTORS)
           | ~frame["cold"].isin([0, 1]) | ~frame["hot"].isin([0, 1]))
    if bad.any():
        print(f"  {path.name}: se descartan {int(bad.sum())} filas ilegibles")
    frame = frame.loc[~bad].sort_values(["timestamp"], kind="stable")
    frame[["cold", "hot"]] = frame[["cold", "hot"]].astype(int)
    assert set(frame["cold"].unique()) <= {0, 1} and set(frame["hot"].unique()) <= {0, 1}
    assert not (frame["cold"].eq(1) & frame["hot"].eq(1)).any(), "frío y caliente abiertos a la vez"
    t0 = frame["timestamp"].min()
    t_end = frame["timestamp"].max()
    events, gaps = [], []
    for i, name in enumerate(REACTORS):
        g = frame.loc[frame["fermentador"].eq(name)].drop_duplicates("timestamp", keep="last")
        state = g["cold"].to_numpy() + 2 * g["hot"].to_numpy()  # 0 reposo, 1 frío, 2 caliente
        secs = ((g["timestamp"] - t0).dt.total_seconds()).round().astype(int).to_numpy()
        change = pd.Series(state).ne(pd.Series(state).shift()).to_numpy()
        events += [(int(t), i, int(s)) for t, s in zip(secs[change], state[change])]
        dt = pd.Series(secs).diff().to_numpy()
        gaps += [[int(secs[k - 1]), int(secs[k]), i] for k in range(1, len(secs)) if dt[k] > GAP_S]
    events.sort()
    return {
        "t0": t0.strftime("%Y-%m-%dT%H:%M:%S"),
        "duration": int((t_end - t0).total_seconds()),
        "events": [list(e) for e in events],
        "gaps": gaps,
    }


def main() -> None:
    out = {}
    for key, spec in DATASETS.items():
        data = extract(spec["path"])
        t0 = pd.Timestamp(data["t0"])
        data["label"] = spec["label"]
        data["marks"] = [[int((pd.Timestamp(t) - t0).total_seconds()), text] for t, text in spec["marks"]]
        out[key] = data
        print(f"{key}: {data['t0']} + {data['duration'] / 86400:.1f} d, {len(data['events'])} cambios, "
              f"{len(data['gaps'])} huecos > {GAP_S} s")
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text("window.VALVE_DATASETS = " + json.dumps(out, separators=(",", ":")) + ";\n", encoding="utf-8")
    print(f"{OUT.relative_to(ROOT)}: {OUT.stat().st_size / 1024:.0f} KiB")


if __name__ == "__main__":
    main()
