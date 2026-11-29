import { gettype, todo } from "../../utils.js";
import { CONTAINER_REFERENCE, evalRef } from "./AspectRation.js";

// const cord_pattern = /^(-?\d+):(-?\d+)$/

export class Cord {
    #x; #offset_x;
    #y; #offset_y;

    #reference; #parent_size; #parent; #parent_ref; #self;

    /***
     * @param {number} x
     * @param {number} y 
     */
    constructor(x, y) {
        this.#x = x
        this.#y = y
        if (gettype(x) != 'number' || gettype(y) != 'number') {
            this.#reference = true
            this.#offset_x = 0; this.#offset_y = 0
            this.#parent_size = Cord.empty()
            this.#parent = Cord.empty()
            this.#parent_ref = Cord.empty()
            this.#self = Cord.empty()
        }
    }

    /***
     * It gives you a new Instance of Cord, with (0, 0).
     * @returns {Cord}
     */
    static empty() {
        return new Cord(0, 0)
    }

    /***
     * It gives you a new Instance of Cord, with (WRAP_CONTENT, WRAP_CONTENT).
     * @returns {Cord}
     */
    static wrap() {
        return new Cord(CONTAINER_REFERENCE.WRAP_CONTENT, CONTAINER_REFERENCE.WRAP_CONTENT)
    }

    /***
     * It lets you assing the containers of a reference, who are used when evaluating the references.
     * @param {Cord} parent The parent container/max size.
     * @param {Cord} parent_ref The parent reference.
     * @param {Cord} self Own space ocupation/inner size.
     */
    assing_containers(parent_size, parent, parent_ref, self) {
        this.#parent_size = parent_size
        this.#parent = parent;
        this.#parent_ref = parent_ref;
        this.#self = self;
    }

    /***
     * Returns the x cord, in case you are using a reference its returns the evaluated value in x.
     * @returns {number}
     */
    get x() {
        if (!this.#reference)
            return this.#x
        const evaluated_x = evalRef(this.#parent_size, this.#parent, this.#parent_ref, this.#self, this.#x, 'x')
        return evaluated_x + this.#offset_x
    }

    /***
     * Returns the y cord, in case you are using a reference its returns the evaluated value in y.
     * @returns {number}
     */
    get y() {
        if (!this.#reference)
            return this.#y
        const evaluated_y = evalRef(this.#parent_size, this.#parent, this.#parent_ref, this.#self, this.#y, 'y')
        return evaluated_y + this.#offset_y
    }

    get raw_x() {return this.#x}
    get raw_y() {return this.#y}

    set x(value) {
        if (this.#reference)
            this.#offset_x = value
        else
            this.#x = value
    }

    set y(value) {
        if (this.#reference)
            this.#offset_y = value
        else
            this.#y = value
    }

    /***
     * Returns the x cord, in case you are using a reference its returns the evaluated value in x.
     * @returns {number}
     */
    get 0() { return this.x }
    /***
     * Returns the y cord, in case you are using a reference its returns the evaluated value in y.
     * @returns {number}
     */
    get 1() { return this.y }

    /***
     * Create a exact copy of the current Cord.
     * @returns {Cord}
     */
    copy() {
        const new_cord = new Cord(this.#x, this.#y)
        if (!this.#reference)
            return new_cord
        new_cord.#reference = true
        new_cord.#offset_y = this.#offset_y; new_cord.#offset_x = this.#offset_x
        new_cord.#parent_size = this.#parent_size
        new_cord.#parent = this.#parent; new_cord.#parent_ref = this.#parent_ref
        new_cord.#self = this.#self
        return new_cord
    }
    
    flat() {
        return new Cord(this.x, this.y)
    }

    /***
     * Add to the current Cord another Cord, object {x: number, y: number} or 2 numbers.
     * In the case of adding a Cord4, it will be used as: {x: cord4.x + cord4.h, y: cord4.y + cord4.w}
     * @param {Cord4|Cord|{x: number, y: number}|number} cord 
     * @param {number?} y Just needed if the first param is a number 
     */
    add(cord, y) {
        switch (gettype(cord)) {
            case 'Cord4':
                this.x += cord.x + cord.h
                this.y += cord.y + cord.w
                break
            case 'Cord':
            case 'object':
                this.x += cord.x
                this.y += cord.y
                break;
            case 'number':
                this.x += cord
                this.y += y
                break
            default:
                todo()
        }

        return this
    }

    /***
     * Subtract to the current Cord another Cord, object {x: number, y: number} or 2 numbers.
     * In the case of adding a Cord4, it will be used as: {x: cord4.x + cord4.h, y: cord4.y + cord4.w}
     * @param {Cord4|Cord|{x: number, y: number}|number} cord 
     * @param {number?} y Just needed if the first param is a number 
     */
    sub(cord, y) {
        switch (gettype(cord)) {
            case 'Cord4':
                this.x -= cord.x + cord.h
                this.y -= cord.y + cord.w
                break
            case 'Cord':
            case 'object':
                this.x -= cord.x
                this.y -= cord.y
                break;
            case 'number':
                this.x -= cord
                this.y -= y
                break
            default:
                todo()
        }

        return this
    }

    apply(fn, fn2) {
        this.x = fn == null?this.x:fn(this.x)
        if (fn2 != undefined)
            this.y = fn2 == null?this.y:fn2(this.y)
        else
            this.y = fn == null?this.y:fn(this.y)
        return this
    }

    /***
     * Add to a copy of the current Cord another Cord, object {x: number, y: number} or 2 numbers.
     * In the case of adding a Cord4, it will be used as: {x: cord4.x + cord4.h, y: cord4.y + cord4.w}
     * @param {Cord4|Cord|{x: number, y: number}|number} cord 
     * @param {number?} y Just needed if the first param is a number 
     */
    toAdd(cord, y) {
        const new_cord = this.copy()
        return new_cord.add(cord, y)
    }

    /***
     * Subtract to a copy of the current Cord another Cord, object {x: number, y: number} or 2 numbers.
     * In the case of subtracting a Cord4, it will be used as: {x: cord4.x + cord4.h, y: cord4.y + cord4.w}
     * @param {Cord4|Cord|{x: number, y: number}|number} cord 
     * @param {number?} y Just needed if the first param is a number 
     */
    toSub(cord, y) {
        const new_cord = this.copy()
        return new_cord.sub(cord, y)
    }

    toApply(fn, fn2) {
        const new_cord = this.copy()
        return new_cord.apply(fn, fn2)
    }

    toString(fix) {
        if (fix) {
            if (this.#reference)
                return `(${this.x.toFixed(fix)}, ${this.y.toFixed(fix)}): (${this.#x.toFixed(fix)}, ${this.#y.toFixed(fix)}) + (${this.#offset_x.toFixed(fix)}, ${this.#offset_y.toFixed(fix)})`
            return `(${this.x.toFixed(fix)}, ${this.y.toFixed(fix)})`
        }
        if (this.#reference)
            return `(${this.x}, ${this.y}): (${this.#x}, ${this.#y}) + (${this.#offset_x}, ${this.#offset_y})`
        return `(${this.x}, ${this.y})`
    }
}
