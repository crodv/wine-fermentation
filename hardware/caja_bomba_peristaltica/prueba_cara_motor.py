# -*- coding: utf-8 -*-
"""Piezas de prueba de la cara por donde entra el motor, recortadas de la base de caja_bomba.py.

Como salen del mismo sólido, el agujero en rombo, la muesca del conector, el collar guía y la
cuna en V son idénticos a los de la caja completa. Ambas se imprimen paradas sobre su franja de
piso, en la misma orientación que la base, para que el agujero salga con la misma precisión.

- prueba_cara_motor.stl: la cara entera (150 mm de ancho) con los primeros 15 mm de la base.
- prueba_cara_motor_cuna.stl: versión rápida, solo la zona del motor: pared alrededor del
  collar, franja de piso y cuna en V. Sin torres de la tapa ni el resto del ancho de la caja.

Uso:  freecadcmd.exe prueba_cara_motor.py
"""
import math
import os
import sys

try:
    CARPETA = os.path.dirname(os.path.abspath(__file__))
except NameError:
    CARPETA = os.getcwd()
os.environ["CAJA_SOLO_GEOMETRIA"] = "1"
sys.path.insert(0, CARPETA)
sys.dont_write_bytecode = True
import caja_bomba as cb  # noqa: E402
import MeshPart  # noqa: E402
import Part  # noqa: E402
from FreeCAD import Vector as V  # noqa: E402

# Cara entera
FONDO_PRUEBA = 15.0            # mm de la base desde la cara exterior (pared 3 + collar 8 + margen)

# Versión con cuna
MARGEN_COLLAR = 6.0            # pared que queda a cada lado del collar
MARGEN_CUNA = 2.0              # piso que queda detrás de la cuna
SEMI_DIAG_COLLAR = (cb.MOTOR_LADO + 2 * cb.HOLGURA_MOTOR + 2 * cb.COLLAR_ESPESOR) / 2 * math.sqrt(2)
CUNA_X0 = cb.MOTOR_X - SEMI_DIAG_COLLAR - MARGEN_COLLAR
CUNA_X1 = cb.MOTOR_X + SEMI_DIAG_COLLAR + MARGEN_COLLAR
FONDO_CUNA = cb.CUNA_Y + cb.CUNA_ANCHO + MARGEN_CUNA


def recortar(base, x0, x1, fondo, nombre):
    ventana = Part.makeBox(x1 - x0, fondo + 1, cb.ALTO_BASE + 2, V(x0, -1, -1))
    return cb.solido_principal(base.common(ventana).removeSplitter(), nombre)


def construir_prueba(base=None):
    base = cb.construir_base() if base is None else base
    return recortar(base, -1, cb.CAJA_X + 1, FONDO_PRUEBA, "prueba_cara_motor")


def construir_prueba_cuna(base=None):
    base = cb.construir_base() if base is None else base
    pieza = recortar(base, CUNA_X0, CUNA_X1, FONDO_CUNA, "prueba_cara_motor_cuna")
    pieza.translate(V(-CUNA_X0, 0, 0))     # deja la pieza en x >= 0 para el slicer
    return pieza


def exportar_stl(pieza, nombre):
    bb = pieza.BoundBox
    print("%s valida=%s solidos=%d volumen=%.0f mm3 tamaño %.1f x %.1f x %.1f mm"
          % (nombre, pieza.isValid(), len(pieza.Solids), pieza.Volume, bb.XLength, bb.YLength, bb.ZLength))
    os.makedirs(os.path.join(CARPETA, "stl"), exist_ok=True)
    ruta = os.path.join(CARPETA, "stl", nombre + ".stl")
    malla = MeshPart.meshFromShape(Shape=pieza, LinearDeflection=0.05,
                                   AngularDeflection=math.radians(10), Relative=False)
    malla.write(ruta)
    print("  STL:", ruta, "triangulos", malla.CountFacets, "cerrada", malla.isSolid())


def main():
    base = cb.construir_base()
    exportar_stl(construir_prueba(base), "prueba_cara_motor")
    exportar_stl(construir_prueba_cuna(base), "prueba_cara_motor_cuna")


if os.environ.get("PRUEBA_SOLO_GEOMETRIA") != "1":
    main()
