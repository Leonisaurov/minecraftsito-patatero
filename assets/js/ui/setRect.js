"use strict"

/**
 * Geometría absoluta compartida por los menús que colocan vistas en
 * coordenadas de canvas (inventario, horno, creativo). Fija position/size/
 * inner/used SIN pasar por resize(): los slots la fijan layout() y llamar a
 * resize aquí provocaba ciclos resize_up (O(n²) por cambio de inventario).
 * El dibujo y el hit-test comparten exactamente estos rects.
 */
import { Cord } from "./measures/cord.js"

export function setRect(view, x, y, w, h) {
    view.defined_position = new Cord(x, y)
    view.position = new Cord(x, y)
    view.defined_size = new Cord(w, h)
    view.size = new Cord(w, h)
    view.inner_size = view.size.toSub(view.padding)
    view.total_inner_size = view.inner_size.copy()
    view.used_size = new Cord(w, h)
    return view
}

export default setRect
