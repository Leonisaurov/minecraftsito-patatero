export class Color {
    static TRANSPARENT = new Color()

    constructor(red, green, blue, alpha) {
        /** @type {number} */
        this.red = red ?? 0
        /** @type {number} */
        this.green = green ?? 0
        /** @type {number} */
        this.blue = blue ?? 0

        /** @type {number} */
        this.alpha = alpha ?? 255
    }

    static from(obj) {
        if (obj == null || obj == undefined)
            return Color.TRANSPARENT

        if(typeof obj == 'object') {
            if (Array.isArray(obj))
                return new Color(obj[0], obj[1], obj[2], obj[3])

            if (obj.constructor.name == 'Color')
                return obj.copy()
        }
        
        if (typeof obj == 'string') {
            if (obj.startsWith('#'))
                return Color.fromHex(obj)
            else
                return Color.fromKeyword(obj)
        } else if (typeof obj == 'number') {
            return new Color(obj)
        }

        throw new Error('Unknown color reprecentation: ' + obj)
    }

    /**
        * @param {string} hex 
        */
    static fromHex(hex) {
        if (hex.startsWith('#'))
            hex = hex.substring(1)
        const color = new Color(0, 0, 0, 0)
        color.alpha = null

        switch(hex.length) {
            case 3:
                color.alpha = 255
            case 4:
                color.red       =   (parseInt(hex[0], 16) + 1) ** 2 - 1
                color.green     =   (parseInt(hex[1], 16) + 1) ** 2 - 1
                color.blue      =   (parseInt(hex[2], 16) + 1) ** 2 - 1
                color.alpha     ??= (parseInt(hex[3], 16) + 1) ** 2 - 1
                break;
            case 6:
                color.alpha = 255
            case 8:
                color.red       =   parseInt(hex.substring(0, 2), 16)
                color.green     =   parseInt(hex.substring(2, 4), 16)
                color.blue      =   parseInt(hex.substring(4, 6), 16)
                color.alpha     ??= parseInt(hex.substring(6, 8), 16)
                break;
            default:
                    throw new Error('Cannot parse the hex code: ' + hex)
        }

        return color
    }

    /**
        * @param {string} keyword 
        */
    static fromKeyword(keyword) {
        const temp = document.createElement('div')
        temp.style.color = keyword
        temp.style.display = 'none'

        document.body.append(temp)

        const computedColor = window.getComputedStyle(temp).color
        temp.remove()

        const rgb_pattern = /^rgb\((\d+), (\d+), (\d+)\)$/
        const [_, r, g, b] = rgb_pattern.exec(computedColor)

        const color = new Color(r, g, b)
        return color
    }

    toHex() {
        let hex = '#'
        hex += this.red.toString(16)
        hex += this.green.toString(16)
        hex += this.blue.toString(16)
        if (this.alpha != 255)
            hex += this.alpha.toString(16)

        return hex
    }

    toString() {
        if (this == Color.TRANSPARENT)
            return ''
        return `rgba(${this.red}, ${this.green}, ${this.blue}, ${this.alpha})`
    }

    copy() {
        return new Color(this.red, this.green, this.blue, this.alpha)
    }
}
