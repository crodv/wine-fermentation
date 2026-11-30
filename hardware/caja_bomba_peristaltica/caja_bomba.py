# -*- coding: utf-8 -*-
"""Caja paramétrica para bomba peristáltica Honlite (NEMA 17) + ESP32 + DRV8825 + TFT 3.5".

Uso: FreeCAD > Macro > Ejecutar, o en consola:
    freecadcmd.exe caja_bomba.py
Genera caja_bomba.FCStd, caja_bomba.step y stl/{base,tapa,pata}.stl en esta carpeta.
Coordenadas: X izquierda->derecha y Z hacia arriba vistas desde el frente (pared del motor, y = 0).
"""
import math
import os

import FreeCAD as App
import Part
from FreeCAD import Vector as V

# ============================ PARÁMETROS (mm) ============================
CAJA_X = 150.0
CAJA_Y = 150.0
ALTO_TOTAL = 80.0              # base + tapa, sin patas
PARED = 3.0
PISO = 3.0
TAPA = 3.0
RADIO_EXT = 5.0                # redondeo de las aristas verticales exteriores

# Motor NEMA 17: entra completo por la pared frontal; el cabezal queda por fuera
MOTOR_LADO = 42.3
HOLGURA_MOTOR = 0.35           # por lado
CHAFLAN_AGUJERO = 1.0          # esquinas del agujero; 1 mm deja pasar incluso un motor de esquinas vivas
GIRO_MOTOR = 45.0
MOTOR_X = CAJA_X / 2
ALTURA_EJE_MESA = 65.0         # centro del eje sobre la mesa (conectores ~60 mm bajo el eje)
ALTO_PATAS = 25.0

# Muesca para el conector lateral del motor: borde inferior derecho visto desde afuera
MUESCA_DESDE_ESQUINA = 8.0     # medido desde la esquina derecha del rombo, a lo largo del borde
MUESCA_LARGO = 21.0            # conector de 17 mm + margen
MUESCA_PROF = 6.0              # conector sobresale 5 mm + 1 mm de holgura

COLLAR_LARGO = 8.0             # guía hacia el interior alrededor del agujero
COLLAR_ESPESOR = 2.5

# Cuna en V bajo el motor (con túnel para brida plástica)
CUNA_Y = 20.0                  # inicio, desde la cara exterior de la pared frontal (en 22 tapaba parte del conector)
CUNA_ANCHO = 12.0
CUNA_ALTO_V = 22.0
HOLGURA_CUNA = 0.3
BRIDA_ANCHO = 5.5
BRIDA_ALTO = 1.5               # paredes verticales del túnel; encima lleva techo en punta a 45° (sin soportes)

# Fijación de la tapa (M3)
TORRE_INSET = 7.0
TORRE_D = 9.0
TORRE_AGUJERO_D = 2.6          # 2.6 = M3 autorroscante; 4.0 = inserto térmico M3
TORRE_AGUJERO_PROF = 10.0
TAPA_AGUJERO_D = 3.4
LABIO_ALTO = 4.0
LABIO_ESPESOR = 2.0
LABIO_HOLGURA = 0.3

# Pantalla TFT 3.5" SPI (XMRTM35018-SPI, 480x320) montada bajo la tapa
TFT_PCB = (98.0, 56.0)
TFT_AGUJEROS = (92.0, 50.0)    # entre centros
TFT_CX = CAJA_X / 2
TFT_CY = 105.0
TFT_VENTANA = (76.0, 51.0)     # área activa 73.4 x 49.0
TFT_VENTANA_DESPLAZ_X = 0.0    # corrige si el área visible no está centrada en la placa
TFT_SEPARACION = 5.0           # grosor vidrio + táctil = distancia tapa -> PCB
TFT_POSTE_D = 6.0
TFT_POSTE_AGUJERO_D = 2.6
VENTANA_CHAFLAN = 1.0

# Pasacables laterales (prensaestopas PG7)
PASACABLE_D = 12.5
PASACABLE_Y = 95.0
PASACABLE_Z = 40.0

# Pared trasera
JACK_D = 11.0                  # jack DC 5.5x2.1 de panel (DC-022)
JACK_X = 35.0
JACK_Z = 40.0
USB_X = 100.0
USB_Z = 21.0
USB_ANCHO = 13.0
USB_ALTO = 11.0

# Ventilación en paredes laterales
VENT_N = 7
VENT_Y0 = 66.0
VENT_PASO = 8.0
VENT_ANCHO = 3.0
VENT_Z = (50.0, 68.0)

# Patas (pieza aparte, imprimir 4)
PATA_D = 16.0
PATA_INSET = 14.0              # centro de la pata desde cada borde; la cabeza del tornillo libra la torre por 2.4 mm
PATA_AGUJERO_D = 2.6
PATA_AGUJERO_PROF = 15.0
PISO_AGUJERO_PATA_D = 3.4

# Solo para las piezas de referencia (no se imprimen)
REF_CARA_MOTOR_Y = 12.0        # cara frontal del motor detrás de la cara exterior de la pared
REF_MOTOR_LARGO = 48.0
REF_CONECTOR_LARGO = 12.0
REF_CABEZAL = (60.0, 35.0, 80.0)   # ancho, fondo, alto
REF_CABEZAL_SOBRE_EJE = 35.0
REF_CONECTORES_BAJO_EJE = 60.0
REF_PLACA_CX = CAJA_X / 2      # protoboard con ESP32 + DRV8825, pegada al piso (la base no lleva postes)
REF_PLACA_CY = 110.0
REF_PLACA_TAM = (90.0, 70.0)
# ========================================================================

ALTO_BASE = ALTO_TOTAL - TAPA
MOTOR_Z = ALTURA_EJE_MESA - ALTO_PATAS


def caja_redondeada(x, y, z, dx, dy, dz, r):
    b = Part.makeBox(dx, dy, dz, V(x, y, z))
    if r <= 0:
        return b
    verticales = [e for e in b.Edges
                  if abs(e.Vertexes[0].Point.z - e.Vertexes[1].Point.z) > 1e-6]
    return b.makeFillet(r, verticales)


def girar(pts, grados):
    a = math.radians(grados)
    c, s = math.cos(a), math.sin(a)
    return [(u * c - v * s, u * s + v * c) for u, v in pts]


def prisma_xz(pts, cx, cz, y0, y1):
    vs = [V(cx + u, y0, cz + v) for u, v in pts]
    vs.append(vs[0])
    return Part.Face(Part.makePolygon(vs)).extrude(V(0, y1 - y0, 0))


def cuadrado_achaflanado(lado, c):
    h = lado / 2
    return [(h - c, -h), (h, -h + c), (h, h - c), (h - c, h),
            (-h + c, h), (-h, h - c), (-h, -h + c), (-h + c, -h)]


def rect(u0, u1, v0, v1):
    return [(u0, v0), (u1, v0), (u1, v1), (u0, v1)]


def rect_wire(cx, cy, w, h, z):
    pts = [V(cx - w / 2, cy - h / 2, z), V(cx + w / 2, cy - h / 2, z),
           V(cx + w / 2, cy + h / 2, z), V(cx - w / 2, cy + h / 2, z)]
    return Part.makePolygon(pts + [pts[0]])


def esquinas(inset):
    return [(inset, inset), (CAJA_X - inset, inset),
            (inset, CAJA_Y - inset), (CAJA_X - inset, CAJA_Y - inset)]


def cil_z(d, z0, z1, x, y):
    return Part.makeCylinder(d / 2, z1 - z0, V(x, y, z0), V(0, 0, 1))


def movido(shape, vec):
    s = shape.copy()
    s.translate(vec)
    return s


def perfil_agujero_motor():
    lado = MOTOR_LADO + 2 * HOLGURA_MOTOR
    return girar(cuadrado_achaflanado(lado, CHAFLAN_AGUJERO), GIRO_MOTOR)


def perfil_muesca(prof_extra=0.0):
    hm = MOTOR_LADO / 2
    u1 = hm - MUESCA_DESDE_ESQUINA
    u0 = u1 - MUESCA_LARGO
    return girar(rect(u0, u1, -hm - MUESCA_PROF - prof_extra, -hm + 1.0), GIRO_MOTOR)


def construir_cuna():
    y0 = CUNA_Y
    z_apice = MOTOR_Z - (MOTOR_LADO / 2 + HOLGURA_CUNA) * math.sqrt(2)
    media = CUNA_ALTO_V + 5.0
    bloque = Part.makeBox(2 * media, CUNA_ANCHO, z_apice + CUNA_ALTO_V - (PISO - 1),
                          V(MOTOR_X - media, y0, PISO - 1))
    v = prisma_xz([(0, 0), (-200, 200), (200, 200)], MOTOR_X, z_apice, y0 - 1, y0 + CUNA_ANCHO + 1)
    # túnel con perfil de casita: piso plano y techo a 45°, se imprime sin puente ni soportes
    yc, w = y0 + CUNA_ANCHO / 2, BRIDA_ANCHO / 2
    perfil = [V(MOTOR_X - media - 1, yc + dy, PISO + dz)
              for dy, dz in ((-w, 0), (w, 0), (w, BRIDA_ALTO), (0, BRIDA_ALTO + w), (-w, BRIDA_ALTO))]
    tunel = Part.Face(Part.makePolygon(perfil + [perfil[0]])).extrude(V(2 * media + 2, 0, 0))
    return bloque.cut(v).cut(tunel)


def construir_base():
    base = caja_redondeada(0, 0, 0, CAJA_X, CAJA_Y, ALTO_BASE, RADIO_EXT)
    base = base.cut(caja_redondeada(PARED, PARED, PISO, CAJA_X - 2 * PARED, CAJA_Y - 2 * PARED,
                                    ALTO_BASE, max(RADIO_EXT - PARED, 0.5)))

    agregados = [cil_z(TORRE_D, PISO - 0.5, ALTO_BASE, x, y) for x, y in esquinas(TORRE_INSET)]
    lado_collar = MOTOR_LADO + 2 * HOLGURA_MOTOR + 2 * COLLAR_ESPESOR
    collar = prisma_xz(girar(cuadrado_achaflanado(lado_collar, CHAFLAN_AGUJERO), GIRO_MOTOR),
                       MOTOR_X, MOTOR_Z, 0.5, PARED + COLLAR_LARGO)
    techo_collar = ALTO_BASE - LABIO_ALTO - 0.5
    agregados.append(collar.common(Part.makeBox(CAJA_X, CAJA_Y, techo_collar)))
    agregados.append(construir_cuna())
    base = base.fuse(agregados)

    fondo = PARED + COLLAR_LARGO + 1
    # el conector entra pasando sobre la cuna, así que la muesca la atraviesa también
    fondo_muesca = max(fondo, CUNA_Y + CUNA_ANCHO + 1)
    cortes = [prisma_xz(perfil_agujero_motor(), MOTOR_X, MOTOR_Z, -1, fondo),
              prisma_xz(perfil_muesca(), MOTOR_X, MOTOR_Z, -1, fondo_muesca)]
    cortes += [cil_z(TORRE_AGUJERO_D, ALTO_BASE - TORRE_AGUJERO_PROF, ALTO_BASE + 1, x, y)
               for x, y in esquinas(TORRE_INSET)]
    cortes += [cil_z(PISO_AGUJERO_PATA_D, -1, PISO + 1, x, y) for x, y in esquinas(PATA_INSET)]
    for x0 in (-1, CAJA_X - PARED - 1):
        cortes.append(Part.makeCylinder(PASACABLE_D / 2, PARED + 2, V(x0, PASACABLE_Y, PASACABLE_Z), V(1, 0, 0)))
        for i in range(VENT_N):
            cortes.append(Part.makeBox(PARED + 2, VENT_ANCHO, VENT_Z[1] - VENT_Z[0],
                                       V(x0, VENT_Y0 + i * VENT_PASO, VENT_Z[0])))
    y_tras = CAJA_Y - PARED - 1
    cortes.append(Part.makeCylinder(JACK_D / 2, PARED + 2, V(JACK_X, y_tras, JACK_Z), V(0, 1, 0)))
    cortes.append(Part.makeBox(USB_ANCHO, PARED + 2, USB_ALTO,
                               V(USB_X - USB_ANCHO / 2, y_tras, USB_Z - USB_ALTO / 2)))
    return solido_principal(base.cut(cortes).removeSplitter(), "base")


def solido_principal(shape, nombre):
    """Descarta astillas que los cortes dejan sueltas; avisa si lo descartado no es despreciable."""
    if len(shape.Solids) <= 1:
        return shape
    solidos = sorted(shape.Solids, key=lambda s: s.Volume, reverse=True)
    for s in solidos[1:]:
        if s.Volume > 1.0:
            print("AVISO: %s tiene un trozo suelto de %.1f mm3 en %s" % (nombre, s.Volume, s.BoundBox))
    return solidos[0]


def construir_tapa():
    """En posición de montaje relativa: cara interior en z = 0, cara exterior en z = TAPA."""
    tapa = caja_redondeada(0, 0, 0, CAJA_X, CAJA_Y, TAPA, RADIO_EXT)

    o = PARED + LABIO_HOLGURA
    i = o + LABIO_ESPESOR
    labio = caja_redondeada(o, o, -LABIO_ALTO, CAJA_X - 2 * o, CAJA_Y - 2 * o, LABIO_ALTO + 0.5,
                            max(RADIO_EXT - PARED - LABIO_HOLGURA, 0.5))
    labio = labio.cut(caja_redondeada(i, i, -LABIO_ALTO - 1, CAJA_X - 2 * i, CAJA_Y - 2 * i,
                                      LABIO_ALTO + 1, 0))
    labio = labio.cut([cil_z(TORRE_D + 1.5, -LABIO_ALTO - 1, 0, x, y) for x, y in esquinas(TORRE_INSET)])

    ax, ay = TFT_AGUJEROS
    postes_xy = [(TFT_CX + sx * ax / 2, TFT_CY + sy * ay / 2) for sx in (-1, 1) for sy in (-1, 1)]
    postes = [cil_z(TFT_POSTE_D, -TFT_SEPARACION, 0.5, x, y) for x, y in postes_xy]
    tapa = tapa.fuse([labio] + postes)

    vx = TFT_CX + TFT_VENTANA_DESPLAZ_X
    w, h = TFT_VENTANA
    c = VENTANA_CHAFLAN
    chaflan = Part.makeLoft([rect_wire(vx, TFT_CY, w, h, TAPA - c),
                             rect_wire(vx, TFT_CY, w + 2 * c + 0.02, h + 2 * c + 0.02, TAPA + 0.01)], True)
    cortes = [Part.makeBox(w, h, TAPA + 2, V(vx - w / 2, TFT_CY - h / 2, -1)), chaflan]
    cortes += [cil_z(TAPA_AGUJERO_D, -LABIO_ALTO - 1, TAPA + 1, x, y) for x, y in esquinas(TORRE_INSET)]
    cortes += [cil_z(TFT_POSTE_AGUJERO_D, -TFT_SEPARACION - 1, 0, x, y) for x, y in postes_xy]
    return tapa.cut(cortes).removeSplitter()


def construir_pata():
    pata = Part.makeCylinder(PATA_D / 2, ALTO_PATAS)
    inferior = [e for e in pata.Edges
                if isinstance(e.Curve, Part.Circle) and abs(e.Curve.Center.z) < 1e-6]
    pata = pata.makeChamfer(0.8, inferior)
    return pata.cut(cil_z(PATA_AGUJERO_D, ALTO_PATAS - PATA_AGUJERO_PROF, ALTO_PATAS + 1, 0, 0))


def construir_referencias():
    y0 = REF_CARA_MOTOR_Y
    y1 = y0 + REF_MOTOR_LARGO
    perfil = girar(cuadrado_achaflanado(MOTOR_LADO, 3.0), GIRO_MOTOR)
    motor = prisma_xz(perfil, MOTOR_X, MOTOR_Z, y0, y1)
    conector = prisma_xz(perfil_muesca(prof_extra=-1.0), MOTOR_X, MOTOR_Z, y1 - REF_CONECTOR_LARGO, y1)
    anillo = Part.makeCylinder(20.0, y0 - 5.0, V(MOTOR_X, 5.0, MOTOR_Z), V(0, 1, 0))
    motor = motor.fuse([conector, anillo])

    cw, cd, ch = REF_CABEZAL
    z_bajo = MOTOR_Z - (ch - REF_CABEZAL_SOBRE_EJE)
    cabezal = Part.makeBox(cw, cd, ch, V(MOTOR_X - cw / 2, -cd, z_bajo))
    z_punta = MOTOR_Z - REF_CONECTORES_BAJO_EJE
    for dx in (-18, 18):
        cabezal = cabezal.fuse(cil_z(10, z_punta, z_bajo + 1, MOTOR_X + dx, -cd / 2))

    mesa = Part.makeBox(CAJA_X + 60, CAJA_Y + 100, 2, V(-30, -70, -ALTO_PATAS - 2))

    pw, ph = TFT_PCB
    z_pcb = ALTO_BASE - TFT_SEPARACION
    tft = Part.makeBox(pw, ph, 1.6, V(TFT_CX - pw / 2, TFT_CY - ph / 2, z_pcb - 1.6))
    tft = tft.fuse(Part.makeBox(86, 55, TFT_SEPARACION, V(TFT_CX - 43, TFT_CY - 27.5, z_pcb)))
    tft = tft.fuse(Part.makeBox(36, 3, 20, V(TFT_CX - pw / 2 + 3, TFT_CY - 1.5, z_pcb - 21.6)))

    z_perf = PISO
    fw, fh = REF_PLACA_TAM
    electronica = Part.makeBox(fw, fh, 1.6, V(REF_PLACA_CX - fw / 2, REF_PLACA_CY - fh / 2, z_perf))
    y_esp_fin = CAJA_Y - PARED - 1.0
    electronica = electronica.fuse(Part.makeBox(28, 55, 14, V(USB_X - 14, y_esp_fin - 55, z_perf + 1.6)))
    electronica = electronica.fuse(Part.makeBox(16, 21, 24, V(REF_PLACA_CX - 35, REF_PLACA_CY - 20, z_perf + 1.6)))
    return {"motor": motor, "cabezal": cabezal, "mesa": mesa, "tft": tft, "electronica": electronica}


def construir_todo():
    base = construir_base()
    tapa = construir_tapa()
    pata = construir_pata()
    return {
        "base": base,
        "tapa": tapa,
        "pata": pata,
        "tapa_montada": movido(tapa, V(0, 0, ALTO_BASE)),
        "patas_montadas": [movido(pata, V(x, y, -ALTO_PATAS)) for x, y in esquinas(PATA_INSET)],
        "refs": construir_referencias(),
    }


def para_imprimir_tapa(tapa):
    s = tapa.copy()
    s.rotate(V(0, 0, 0), V(1, 0, 0), 180)
    bb = s.optimalBoundingBox()
    s.translate(V(-bb.XMin, -bb.YMin, -bb.ZMin))
    return s


def exportar(salida):
    import Mesh
    import MeshPart

    piezas = construir_todo()
    for nombre in ("base", "tapa", "pata"):
        s = piezas[nombre]
        print("%-5s valida=%s solidos=%d volumen=%.0f mm3 bbox=%s"
              % (nombre, s.isValid(), len(s.Solids), s.Volume, s.BoundBox))

    doc = App.newDocument("CajaBomba")

    def agregar(nombre, shape, color=None, transparencia=0):
        obj = doc.addObject("Part::Feature", nombre)
        obj.Shape = shape
        if App.GuiUp and color:
            obj.ViewObject.ShapeColor = color
            obj.ViewObject.Transparency = transparencia
        return obj

    agregar("Base", piezas["base"], (0.85, 0.85, 0.88))
    agregar("Tapa", piezas["tapa_montada"], (0.85, 0.85, 0.88), 40)
    for k, p in enumerate(piezas["patas_montadas"]):
        agregar("Pata%d" % (k + 1), p, (0.3, 0.3, 0.3))
    grupo = doc.addObject("App::DocumentObjectGroup", "Referencias_no_imprimir")
    colores = {"motor": (0.2, 0.2, 0.2), "cabezal": (0.7, 0.85, 1.0), "mesa": (0.55, 0.35, 0.2),
               "tft": (0.8, 0.1, 0.1), "electronica": (0.1, 0.5, 0.2)}
    for nombre, s in piezas["refs"].items():
        grupo.addObject(agregar("Ref_" + nombre, s, colores[nombre], 50))
    doc.recompute()

    os.makedirs(os.path.join(salida, "stl"), exist_ok=True)
    doc.saveAs(os.path.join(salida, "caja_bomba.FCStd"))
    Part.makeCompound([piezas["base"], piezas["tapa_montada"]] + piezas["patas_montadas"]).exportStep(
        os.path.join(salida, "caja_bomba.step"))
    imprimibles = {"base": piezas["base"], "tapa": para_imprimir_tapa(piezas["tapa"]), "pata": piezas["pata"]}
    for nombre, s in imprimibles.items():
        malla = MeshPart.meshFromShape(Shape=s, LinearDeflection=0.05,
                                       AngularDeflection=math.radians(10), Relative=False)
        malla.write(os.path.join(salida, "stl", nombre + ".stl"))
    print("Archivos generados en", salida)
    return doc


try:
    _CARPETA = os.path.dirname(os.path.abspath(__file__))
except NameError:
    _CARPETA = os.getcwd()

if os.environ.get("CAJA_SOLO_GEOMETRIA") != "1":
    exportar(_CARPETA)
