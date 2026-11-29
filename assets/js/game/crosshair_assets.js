"use strict"

/**
 * Registro dedicado del crosshair para quien dibuja el cursor.
 * Re-exporta `dry` del registro de assets del usuario (sin reemplazarlo) y
 * carga `/assets/images/crosshair.png` a través de esa misma factoría.
 *
 * Uso en la cámara:
 *   import { crosshair } from "../game/crosshair_assets.js"
 *   draw_image(crosshair, mouse.x - 12.5, mouse.y - 12.5, 25, 25)
 */

export { dry } from "../graphics/game_assets.js"
import { dry } from "../graphics/game_assets.js"

export const crosshair = dry('crosshair')
export default crosshair
