export class Color {
    static TRANSPARENT = new Color(0, 0, 0, 0)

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
        // Expansión lineal del dígito de 4 bits: d*16 + d. La antigua
        // (d+1)²-1 comprimía el círculo cromático (#888 daba 80, no 136).
        const nibble = digit => parseInt(digit, 16) * 17
        const color = new Color(0, 0, 0, 0)
        color.alpha = null

        switch(hex.length) {
            case 3:
                color.alpha = 255
            case 4:
                color.red   = nibble(hex[0])
                color.green = nibble(hex[1])
                color.blue  = nibble(hex[2])
                color.alpha ??= nibble(hex[3])
                break;
            case 6:
                color.alpha = 255
            case 8:
                color.red   = parseInt(hex.substring(0, 2), 16)
                color.green = parseInt(hex.substring(2, 4), 16)
                color.blue  = parseInt(hex.substring(4, 6), 16)
                color.alpha ??= parseInt(hex.substring(6, 8), 16)
                break;
            default:
                    throw new Error('Cannot parse the hex code: ' + hex)
        }

        return color
    }

    // Caché de keywords resueltos: el color computado de un nombre CSS no
    // depende del contexto, así que basta resolverlo una vez. Los FALLOS no se
    // cachean (otro stylesheet podría registrar el color más tarde).
    static keywordCache = new Map()
    static keywordProbe = null

    /**
        * @param {string} keyword 
        */
    static fromKeyword(keyword) {
        const cached = Color.keywordCache.get(keyword)
        if (cached)
            return cached.copy()

        // Un único elemento sonda reutilizado: crear y añadir un <div> por
        // llamada forzaba layout + GC en cada color por nombre.
        Color.keywordProbe ??= (() => {
            const probe = document.createElement('div')
            probe.style.display = 'none'
            document.body.append(probe)
            return probe
        })()
        const probe = Color.keywordProbe
        probe.style.color = keyword

        const computedColor = window.getComputedStyle(probe).color
        // Acepta rgb() y rgba(); un keyword inválido computa a transparente.
        const rgb_pattern = /^rgba?\((\d+), (\d+), (\d+)(?:, ([\d.]+))?\)$/
        const match = rgb_pattern.exec(computedColor)
        if (!match)
            throw new Error('Unknown color keyword: ' + keyword)

        const color = new Color(match[1], match[2], match[3],
            match[4] != null ? Math.round(Number(match[4]) * 255) : 255)
        Color.keywordCache.set(keyword, color)
        return color
    }

    toHex() {
        // Con padding: sin él, el round-trip fromHex('#0a0a0a') → toHex()
        // perdía el cero y producía '#aaaa'.
        const byte = value => (value & 255).toString(16).padStart(2, '0')
        let hex = '#' + byte(this.red) + byte(this.green) + byte(this.blue)
        if (this.alpha != 255)
            hex += byte(this.alpha)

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
