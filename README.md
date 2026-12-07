# GRAVA

Recipiente geológico táctil, físico y sonoro. Progressive Web App 100% local-first y offline (sin backend ni cuentas) diseñada para moldear pensamientos, micro-audios, prioridades y desahogos como especímenes minerales sujetos a gravedad, fricción, envejecimiento y sedimentación.

---

## Materiales Minerales

- **Cinabrio — Esquirla Urgente (`#D94126`)**: polígono facetado anguloso. Impacto cerámico seco y agudo.
- **Ocre — Guijarro Idea (`#D4A017`)**: polígono orgánico suavizado. Arenisca cálida mate.
- **Cobre — Bloque Rutina (`#2D6E62`)**: bloque mineral denso y pesado. Resonancia metálica sorda grave.
- **Cobalto — Canica Sonora (`#2447A6`)**: esfera de vidrio mineral translúcido con la forma de onda radial grabada en su interior. Tintineo cristalino limpio.
- **Obsidiana — Desahogo (`#18181B`)**: cristal volcánico afilado. Destrucción cinética pura sin rastro textual en el archivo.

---

## Mecánicas Físicas y Gestos

1. **Moldeo Táctil**: mantener pulsado el fondo vacío (`0.35s` a `2.5s`) hace crecer un polígono mineral bajo el dedo en gramos reales. Al soltar se abre la inscripción editorial (máx. 90 caracteres) y los cuatro pigmentos.
2. **Canica Sonora**: al moldear, deslizar el dedo hacia la izquierda activa la grabación (`MediaRecorder`, hasta `6.0s`) con anillo sismográfico analógico.
3. **Tamiz Físico de Latón**: deslizar o pulsar la lengüeta `TAMIZ` en el borde derecho despliega 5 varillas de latón envejecido que retienen las piezas grandes y dejan caer guijarros pequeños y canicas al inclinar o agitar.
4. **Fusión Tectónica (Brechas)**: arrastrar una piedra y golpearla a alta velocidad contra otra las suelda en una Brecha Mineral bicolor con costura tectónica (reversible desde la Lupa con `ESCINDIR`).
5. **Obsidiana de Desahogo**: lanzar una piedra de obsidiana con fuerza contra cualquier pared la hace estallar en esquirlas y humo efímero, sumando únicamente un trazo de ceniza al estrato del día.
6. **Envejecimiento y Liquen Procedural**: a partir de `24h` brotan filamentos de liquen (`#6B7F5E`) en los vértices y aumenta la fricción un 15%. A las `72h` aparece una costra calcárea que exige golpear la piedra antes de poder fracturarla.
7. **Viento, Gravedad y Fractura**:
   - `VIENTO`: activa el detector de soplido por micrófono (`AnalyserNode`) o el gesto táctil con dos dedos hacia arriba (`Shift + Arrastrar` en escritorio).
   - `GIRO`: calibra acelerómetro/giroscopio en móvil. En escritorio: `A`/`D` o flechas laterales inclinan la gravedad, `W`/arriba invierte y `Espacio` sacude el vaso.
   - **Lupa de Espécimen**: toque corto sobre cualquier piedra para inspeccionar texto, audio, edad y acciones.
   - **Fractura**: mantener pulsado `0.65s` sobre una piedra (o usar `FRACTURAR` en la lupa) la pulveriza en partículas físicas de arena que sedimentan en el lecho del día.

---

## Corte Geológico y Litografía 9:16

- Arrastrar o pulsar la muesca superior (`DD MES · XXXg`) despliega el **Corte Geológico**.
- El carril derecho actúa como **Aguja Geológica sonora**, sintetizando textura granular según la masa y proporción mineral de cada estrato.
- `GRABAR LITOGRAFÍA` genera una lámina vertical PNG `1080×1920` (escala 9:16) lista para descargar o compartir mediante Web Share API.

---

## Desarrollo Local

```bash
npm install
npm run dev
npm run build
npm run preview
```

Almacenamiento persistente íntegramente local mediante `IndexedDB` (`grava_geology_v1`) y caché offline vía Service Worker (`./sw.js`).
