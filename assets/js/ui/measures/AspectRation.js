import { gettype, error } from "../../utils.js"
/***
 * @typedef {import('./cord.js').Cord} Cord
 */

/***
 * @callback AspectRatioFnGenerator
 * @returns {AspectRatioFn}
 */

/***
 * @callback AspectRatioFn
 * @param {Cord} parent_container Parent container/max size.
 * @param {Cord} self_container Self container/inner size.
 * @param {'x' | 'y'} axis Guide the return evaluted axis.
 * @returns {number}
 */

/***
 * @typedef {symbol & {__brand: 'ContainerReference'}} ContainerReference
 * /

/***
 * Evaluate the given reference, and return the relational value on the specified axis.
 * @param {Cord} parent_container Parent container/max size.
 * @param {Cord} parent_ref Parent reference.
 * @param {Cord} self_container Self container/inner size.
 * @param {AspectRatioFn|ContainerReference|number} reference Reference measure
 * @param {'x'|'y'} axis Guide the return evaluated axis.
 * @returns {number}
 */
export const evalRef = (parent_size, parent_container, parent_ref, self_container, reference, axis) => {
    const on_x = axis === 'x'
    switch (gettype(reference)) {
        case CONTAINER_REFERENCE.MATCH_PARENT: 
            if (on_x)
                return parent_ref != undefined && parent_ref.raw_x == CONTAINER_REFERENCE.WRAP_CONTENT?Math.max(self_container.x, parent_container.x):parent_container.x
            return parent_ref != undefined && parent_ref.raw_y == CONTAINER_REFERENCE.WRAP_CONTENT?Math.max(self_container.y, parent_container.y):parent_container.y
        case CONTAINER_REFERENCE.WRAP_CONTENT: return on_x?self_container.x:self_container.y
            // if(on_x)
            //     return parent_ref.raw_x === CONTAINER_REFERENCE.WRAP_CONTENT?self_container.x:Math.min(self_container.x, parent_container.x)
            // return parent_ref.raw_y == CONTAINER_REFERENCE.WRAP_CONTENT?self_container.y:Math.min(self_container.y, parent_container.y)
        case 'function': return reference(parent_size, parent_container, parent_ref, self_container, axis)
        case 'number': return reference
    }
    error(`Unknown measure type: ${gettype(reference)}:${reference}`)
}

/***
 * @type {{WRAP_CONTENT: ContainerReference, MATCH_PARENT: ContainerReference}}
 */
export const CONTAINER_REFERENCE = Object.freeze({
    WRAP_CONTENT: Symbol('wrap_content'),
    MATCH_PARENT: Symbol('match_parent'),
})

/***
 * @type {AspectRatioFnGenerator}
 * @param {Array<AspectRatioFn|ContainerReference|number>} references
 */
export const C_SUM = (...references) => {
    return (parent_size, parent_container, parent_ref, self_container, axis) => {
        let t = 0
        for (const ref of references)
            t += evalRef(parent_size, parent_container, parent_ref, self_container, ref, axis)
        return t
    }
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {Array<AspectRatioFn|ContainerReference|number>} references
 */
export const C_SUB = (...references) => {
    return (parent_size, parent_container, parent_ref, self_container, axis) => {
        let t = evalRef(parent_size, parent_container, parent_ref, self_container, references[0], axis)
        for (let i = 1; i < references.length; i++)
            t -= evalRef(parent_size, parent_container, parent_ref, self_container, references[i], axis)
        return t
    }
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {AspectRatioFn|ContainerReference|number} percentage
 */
export const C_PERCENTAGE = percentage => {
    return (parent_size, parent_container, parent_ref, self_container, axis) => {
        const p = evalRef(parent_size, parent_container, parent_ref, self_container, percentage, axis)
        return (axis === 'x'?parent_container.x:parent_container.y)/100*p
    }
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {number} ratio
 */
export const C_RATIO = ratio => {
    return (__, parent_left_size, _, _2, axis) => {
        return (axis === 'x'?parent_left_size.x:parent_left_size.y)*ratio
    }
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {number} ratio
 */
export const C_XRATIO = ratio => {
    return (__, parent_left_size, _, _2, _3) =>
        parent_left_size.x*ratio
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {number} ratio
 */
export const C_YRATIO = ratio => {
    return (__, parent_left_size, _, _2, _3) =>
        parent_left_size.y*ratio
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {number} ratio
 */
export const C_pRATIO = ratio => {
    return (parent_size, __, _, _2, axis) => {
        return (axis === 'x'?parent_size.x:parent_size.y)*ratio
    }
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {number} ratio
 */
export const C_pXRATIO = ratio => {
    return (parent_size, __, _, _2, _3) =>
        parent_size.x*ratio
}

/***
 * @type {AspectRatioFnGenerator}
 * @param {number} ratio
 */
export const C_pYRATIO = ratio => {
    return (parent_size, __, _, _2, _3) =>
        parent_size.y*ratio
}
