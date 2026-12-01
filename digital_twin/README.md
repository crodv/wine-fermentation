# Gemelo digital hidráulico de F1–F3

Simulador referencial del sistema de agua de los fermentadores: dos anillos de
cañería (caliente y frío), la purga, las cajas con 4 solenoides y las chaquetas.
Reproduce la apertura real de los solenoides registrada por la GUI y calcula
cómo se mueve el agua entre los baños, para estudiar por qué el baño frío
rebalsa mientras el caliente se vacía.

## Abrir

Abre `index.html` en el navegador (doble clic). No necesita instalación ni
internet. Para servirlo localmente:

```
python -m http.server 8765 --directory digital_twin
```

## Archivos

- `index.html`, `style.css`, `app.js`: interfaz (diagrama animado, gráficos,
  tablas y parámetros).
- `model.js`: modelo hidráulico. Bombas con curva cuadrática, cañería de
  20 × 2,8 mm, mangueras y solenoides como resistencias, solenoides cerrados con
  una fuga lineal (distinta en cada sentido), purga, antirretornos opcionales y
  baños JeioTech RW-1025G (cuba de 211 × 340 × 180 mm). En cada instante resuelve
  el balance de caudal en los nodos (Newton con búsqueda en línea).
- `data/valvulas.js`: cambios de estado de los solenoides, generado por
  `build_valve_events.py` desde `backup_global_temperatura*.csv`, sin modificar
  los originales.
- `check_model.js`: verificaciones (`node digital_twin/check_model.js`).

## Supuestos

- Medido: la chaqueta vacía se llena en ~30 s. Con ese dato se calibran las
  resistencias de las ramas.
- Supuestos ajustables: presión y caudal máximo de las bombas, volumen de la
  chaqueta, fuga de los solenoides cerrados, altura relativa de los baños.
- La purga está cerrada en fermentación y las válvulas manuales abiertas.
- Las chaquetas quedan llenas cuando se cierran los solenoides.
- El tamaño del traspaso escala con la fuga supuesta; los estados en que ocurre
  y su sentido dependen poco de ella.
