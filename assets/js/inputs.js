export const keys = {}
const kdown_fns = {}
const kup_fns = {}

export const keyDown = (key, callback) => {
    kdown_fns[key] = callback
}

export const keyUp = (key, callback) => {
    kup_fns[key] = callback
}

document.addEventListener('keydown', ev => {
    if (ev.repeat)
        return
    keys[ev.key] = true
    if (ev.key in kdown_fns)
        kdown_fns[ev.key](ev.key)
    return true
})

document.addEventListener('keyup', ev => {
    if (ev.repeat)
        return
    keys[ev.key] = false
    if (ev.key in kup_fns)
        kup_fns[ev.key](ev.key)
    return true
})

document.addEventListener('contextmenu', ev => {
    ev.preventDefault()
})

document.addEventListener('mousedown', ev => {
    ev.preventDefault()
    if (ev.repeat)
        return
    if (ev.buttons & 1)
        keys['mouseLeft'] = true
    if (ev.buttons & 2)
        keys['mouseRight'] = true
    if (ev.buttons & 4)
        keys['mouseMiddle'] = true
    return true
})

document.addEventListener('mouseup', ev => {
    if (ev.repeat)
        return
    if (ev.buttons & 1 || ev.buttons == 0)
        keys['mouseLeft'] = false
    if (ev.buttons & 2 || ev.buttons == 0)
        keys['mouseRight'] = false
    if (ev.buttons & 4 || ev.buttons == 0)
        keys['mouseMiddle'] = false
    return true
})

export const mouse = { x: 0, y: 0 }
document.addEventListener('mousemove', ev => {
    mouse.x = ev.clientX
    mouse.y = ev.clientY
})
