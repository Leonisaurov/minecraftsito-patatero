"use strict"
import { UI_GRAPHICS } from "./graphics.js"
import { canvas, ctx, draw_image, notify_click, notify_resize, window_size } from "./canvas.js"
import { ACTIONS } from "./controls.js"
import { Cord } from "./map.js"
import { Player } from "./player.js"
import { UI } from "./ui.js"

export class Camera {
    constructor(tiles) {
        this.tiles = tiles
        notify_resize(this)
        notify_click(this)

        this.position = new Cord(0, 0)
        this.camera_offset = Math.ceil(tiles / 2)

        /** @type {Player} */
        this.player = null

        this.ui = new UI()
        this.showUI = /Mobi|Android|iPhone/i.test(navigator.userAgent);

        this.ui.addButton(
            {
                image: UI_GRAPHICS.guiButton,
                always: true,
            },
            new Cord(15, 15),
            new Cord(this.tile_size, this.tile_size * (34 / 112)),
            () => {
                this.showUI = !this.showUI
            }
        )

        this.ui.addButton(
            {
                image: UI_GRAPHICS.inventoryBtn,
                always: true,
            },
            new Cord(canvas.offsetWidth - this.tile_size - 15, 15),
            new Cord(this.tile_size, this.tile_size * (34 / 112)),
            () => {
                this.player.move(ACTIONS.OPEN_INVENTORY)
            }
        )

        this.ui.addButton(
            {
                image: UI_GRAPHICS.button,
                rotate: 90,
            },
            new Cord(this.tile_size + 30, window_size.y - this.tile_size * 3),
            new Cord(this.tile_size, this.tile_size),
            () => {
                this.player.move(ACTIONS.UP)
            }
        )

        this.ui.addButton(
            {
                image: UI_GRAPHICS.button,
                rotate: 0,
            },
            new Cord(15, window_size.y - this.tile_size * 2),
            new Cord(this.tile_size, this.tile_size),
            () => {
                this.player.move(ACTIONS.LEFT)
            }
        )

        this.ui.addButton(
            {
                image: UI_GRAPHICS.aButton,
            },
            new Cord(this.tile_size + 25, window_size.y - this.tile_size * 2),
            new Cord(this.tile_size, this.tile_size),
            () => {
                this.player.move(ACTIONS.INTERACT)
            }
        )

        this.ui.addButton(
            {
                image: UI_GRAPHICS.button,
                rotate: 180,
            },
            new Cord(this.tile_size * 2 + 45, window_size.y - this.tile_size * 2),
            new Cord(this.tile_size, this.tile_size),
            () => {
                this.player.move(ACTIONS.RIGHT)
            }
        )

        this.ui.addButton(
            {
                image: UI_GRAPHICS.button,
                rotate: -90,
            },
            new Cord(this.tile_size + 30, window_size.y - this.tile_size),
            new Cord(this.tile_size, this.tile_size),
            () => {
                this.player.move(ACTIONS.DOWN)
            }
        )
    }

    draw(map) {
        ctx.save()
        ctx.translate(this.offsetX, this.offsetY)

        for (let x = this.tiles - 1; x >= 0; x--) {
            for (let y = this.tiles; y > 0; y--) {
                let block_pos = new Cord(x - this.camera_offset + this.position.x + 1, y - this.camera_offset + this.position.y)
                let block_draw_x = x * this.tile_size
                let block_draw_y = this.camera_size - y * this.tile_size

                if (this.player.selected_block.x == x 
                    && this.player.selected_block.y == y) {
                    ctx.fillStyle = '#f00'
                    ctx.fillRect(block_draw_x, block_draw_y, this.tile_size, this.tile_size)
                }
                draw_image(map.get(block_pos), block_draw_x, block_draw_y, this.tile_size, this.tile_size)

                // ctx.fillStyle = '#000'
                // ctx.fillRect(block_draw_x + this.tile_size / 4, block_draw_y + this.tile_size / 4, this.tile_size / 2, this.tile_size / 2)
                // ctx.fillStyle = '#fff'
                // ctx.fillText(block_pos.toString(), block_draw_x + this.tile_size / 4, block_draw_y + this.tile_size / 2, this.tile_size / 2, this.tile_size / 2)
                // ctx.fillStyle = '#000'
            }
        }

        this.player?.draw()

        ctx.restore()

        ctx.strokeStyle = '#0000ff'
        ctx.strokeRect(this.offsetX, this.offsetY, this.camera_size, this.camera_size)

        const player_abs_pos = this.player.get_abs_pos()

        const font_size = this.camera_size * 16 / 500

        ctx.font = font_size + 'px sans-serif'
        ctx.fillStyle = '#333333bb'
        ctx.fillRect(this.offsetX + this.camera_size - this.tile_size / 12 * 11, this.offsetY + this.camera_size - this.tile_size / 24 * 21, this.tile_size / 6 * 5, this.tile_size / 3)
        ctx.fillStyle = '#eee'
        ctx.fillText(`x: ${player_abs_pos.x}, y: ${player_abs_pos.y}`, this.offsetX + this.camera_size - this.tile_size / 6 * 5, this.offsetY + this.camera_size - this.tile_size / 6 * 5 + font_size, this.tile_size / 3 * 2, this.tile_size / 3)

        this.ui.draw(this.showUI, this)
    }

    set_player(player) {
        this.player = player
    }

    resize() {
        this.tile_size = Math.min(canvas.offsetHeight, canvas.offsetWidth) / this.tiles

        this.camera_size = this.tile_size * this.tiles

        this.offsetX = (canvas.offsetWidth - this.tiles * this.tile_size) / 2
        this.offsetY = (canvas.offsetHeight - this.tiles * this.tile_size) / 2
    }

    move(movement) {
        switch(movement) {
            case ACTIONS.UP:
                this.position.y++;
                break;
            case ACTIONS.DOWN:
                this.position.y--;
                break;
            case ACTIONS.LEFT:
                this.position.x--;
                break;
            case ACTIONS.RIGHT:
                this.position.x++;
                break;
        }
    }

    click(click) {
        this.ui.click(this.showUI, click, this)
    }
}
