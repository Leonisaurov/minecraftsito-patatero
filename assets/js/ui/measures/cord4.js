const cord4_pattern = /^(-?\d+):(-?\d+)~(-?\d+):(-?\d+)$/

export class Cord4 {
    constructor(x, y, h, w) {
        this.x = (x == null?null:parseInt(x))
        this.y = (y == null?null:parseInt(y))
        this.h = (h == null?null:parseInt(h))
        this.w = (w == null?null:parseInt(w))
    }

    get 0() {
        return this.x
    }

    get 1() {
        return this.y
    }

    get 2() {
        return this.h
    }

    get 3() {
        return this.w
    }

    copy() {
        return new Cord4(this.x, this.y, this.h, this.w)
    }

    add(cord) {
        this.x += cord.x;
        this.y += cord.y;
        this.h += cord.h
        this.w += cord.w

        return this
    }

    toAdd(cord) {
        const new_cord = this.copy()
        return new_cord.add(cord)
    }

    sub(cord) {
        this.x -= cord.x;
        this.y -= cord.y;
        this.h -= cord.h
        this.w -= cord.w

        return this
    }

    equals(cord) {
        return (
            this.x == cord.x && this.y == cord.y &&
            this.h == cord.h && this.w == cord.w
        )
    }

    static from(repr) {
        let [_, x, y, h, w] = cord4_pattern.exec(repr)
        if (x && y)
            return new Cord4(x, y, h, w)
    }

    static with(num) {
        return new Cord4(num, num, num, num)
    }

    static empty() {
        return new Cord4(0, 0, 0, 0)
    }

    toString() {
        return `${this.x}:${this.y}~${this.h}:${this.w}`
    }
}


