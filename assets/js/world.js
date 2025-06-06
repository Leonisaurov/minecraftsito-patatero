"use strict"
import { Camera } from "./camera.js";
import { Map } from "./map.js";
import { Player } from './player.js';

export class World {
    constructor(tiles) {
        this.map = new Map()
        this.camera = new Camera(tiles, this.map)
        this.player = new Player(this.camera, this.map)
    }

    draw() {
        this.camera.draw(this.map)
    }
}
