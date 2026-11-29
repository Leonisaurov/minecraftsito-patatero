# Variantes del retrato

Todas las versiones del personaje que se fueron probando, guardadas para
poder alternar entre ellas sin volver a dibujarlas.

| Archivo | Descripción |
|---|---|
| `steve-clasico.png` | La que usa el juego ahora: Steve de frente, expresión neutra. |
| `steve-fanart-v1.png` | Primera recreación del fanart original: pelo escalonado, ojos violetas, camisa cian. |
| `steve-fanart-v2.png` | Igual, con boca más suave y dos filas de pantalón. |
| `steve-fanart-v3.png` | Boca curva dibujada a mayor resolución. |
| `steve-patatero.png` | Paleta unificada con el juego: pupilas teal, cinturón de latón y emblema de papa. |
| `patatin.png` | Personaje inventado al principio (brote en el pelo, túnica y emblema). |

## Cómo cambiar de retrato

En `assets/js/graphics.js`, dentro de `UI_GRAPHICS`:

```js
steve: dry('variants/steve-fanart-v3'),
```

También aparece en `player.js`, `inventory.js` y `ui/ImageView.js` a través
de `UI_GRAPHICS.steve`, así que basta con cambiar esa única línea.

Si se deja `steve: dry('steve')`, se usa la versión clásica actual.

Para regenerar todas las variantes:

```bash
python3 tools/generate_variants.py
```
