/***
 * @returns {'object'|'Array'|'number'|'string'|'bool'|'function'|'Set'|'Cord'|'Cord4'|'TextViewProperties'|null}
 */
export const gettype = e => {
    if (e === null || e === undefined)
        return e
    const t = typeof e
    if (t == 'symbol')
        return e
    if (t != 'object')
        return t
    if (e.constructor.name == 'Object')
        return 'object'
    return e.constructor.name
}

export const todo = () => {
    throw new Error('todo')
}

export const error = err => {
    throw new Error(err)
}
