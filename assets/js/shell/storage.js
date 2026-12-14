"use strict"

/**
 * Esquemas versionados de localStorage.
 *
 * Contrato:
 *  - `v` ausente se trata como v0 (datos del formato anterior).
 *  - Una versión FUTURA nunca se sobrescribe: se avisa y se devuelve el valor
 *    original sin migrar.
 *  - Corrupción o validación fallida NUNCA borra la clave: se avisa y se
 *    devuelve `status:'corrupt'` para que el llamador decida.
 *  - Las migraciones se encadenan de v0→v1→…→versión y se escriben una sola
 *    vez, de forma diferida, para no romper a quien leyó el valor crudo.
 */

const schemas = new Map()

export function registerSchema(key, spec) {
    if (!key || !spec || typeof spec !== 'object')
        return false
    schemas.set(key, spec)
    return true
}

export function getSchema(key) {
    return schemas.get(key) ?? null
}

const safeWarn = (warn, message) => {
    try { warn?.(message) } catch {}
}

/**
 * @returns {{value:any, status:'ok'|'absent'|'migrated'|'future'|'corrupt',
 *            from:number, to:number, notices:string[], raw:string|null}}
 */
export function readVersioned(key, override = null) {
    const spec = override ?? schemas.get(key) ?? {}
    const {
        version = 1, migrations = {}, validate = null, limits = null, warn = null,
    } = spec
    const notices = []
    let raw = null
    try {
        raw = globalThis.localStorage?.getItem(key) ?? null
    } catch {
        safeWarn(warn, `${key}: localStorage no disponible`)
        return { value: null, status: 'corrupt', from: 0, to: version, notices, raw }
    }
    if (raw == null)
        return { value: null, status: 'absent', from: 0, to: version, notices, raw: null }

    let data
    try {
        data = JSON.parse(raw)
    } catch {
        safeWarn(warn, `${key}: JSON corrupto; se conserva el valor original`)
        return { value: null, status: 'corrupt', from: 0, to: version, notices, raw }
    }

    const declared = data && typeof data === 'object' && Number.isInteger(data.v)
        ? data.v : 0
    const from = declared < 0 ? 0 : declared
    if (from > version) {
        safeWarn(warn, `${key}: versión ${from} futura (soporta ${version}); no se modifica`)
        return { value: data, status: 'future', from, to: version, notices, raw }
    }

    let value = data
    let current = from
    while (current < version) {
        const migrate = migrations[current]
        if (typeof migrate !== 'function') {
            safeWarn(warn, `${key}: falta migrador v${current}→v${current + 1}; se conserva`)
            return { value: data, status: 'future', from, to: version, notices, raw }
        }
        try {
            value = migrate(value)
        } catch (error) {
            safeWarn(warn, `${key}: migración v${current} falló (${error?.message ?? error}); se conserva`)
            return { value: data, status: 'corrupt', from, to: version, notices, raw }
        }
        current++
    }

    if (validate) {
        let error = null
        try { error = validate(value) } catch (e) { error = e }
        if (error) {
            safeWarn(warn, `${key}: dato inválido (${error?.message ?? error}); se conserva`)
            return { value: data, status: 'corrupt', from, to: version, notices, raw }
        }
    }

    if (limits && value && typeof value === 'object') {
        const result = limits(value)
        if (result && result.ok === false) {
            notices.push(`${key}: ${result.reason ?? 'límite excedido'}`)
            safeWarn(warn, notices[notices.length - 1])
        }
    }

    const migrated = from < version
    // NUNCA escribir durante una lectura: los arneses siembran y restauran
    // valores crudos, y un lector no debe tener efectos secundarios. La
    // migración se persiste en el primer writeVersioned del llamador.
    return {
        value: migrated && value && typeof value === 'object' && !Array.isArray(value)
            ? { ...value, v: version } : value,
        status: migrated ? 'migrated' : 'ok',
        from, to: version, notices, raw,
    }
}

/** Lectura cruda para dueños de esquemas que gestionan su propio formato. */
export function readRaw(key) {
    try { return globalThis.localStorage?.getItem(key) ?? null } catch { return null }
}

/** Claves del almacenamiento (para exportar todo el estado de un mundo). */
export function listRawKeys() {
    try { return Object.keys(globalThis.localStorage ?? {}) } catch { return [] }
}

/** Escritura cruda para dueños de formatos propios (export/import de mundos). */
export function writeRaw(key, value) {
    try {
        globalThis.localStorage?.setItem(key, String(value))
        return true
    } catch { return false }
}

/** Borra una clave y devuelve si existía. Nunca lanza (cuota/privacidad). */
export function removeRaw(key) {
    try {
        const existed = globalThis.localStorage?.getItem(key) != null
        globalThis.localStorage?.removeItem(key)
        return existed
    } catch { return false }
}

export function writeVersioned(key, version, value) {
    // Una versión futura jamás se degrada: otro cliente más nuevo escribió
    // esa clave y debemos conservarla.
    try {
        const raw = globalThis.localStorage?.getItem(key)
        if (raw != null) {
            let current = null
            let corrupt = false
            try { current = JSON.parse(raw) } catch { corrupt = true }
            if (!corrupt && current && typeof current === 'object' &&
                Number.isInteger(current.v) && current.v > version)
                return false
            if (corrupt || !current || typeof current !== 'object') {
                // No se pisa un valor corrupto sin más: se conserva una copia
                // recuperable antes de escribir el nuevo payload.
                try {
                    globalThis.localStorage?.setItem(`${key}.corrupt.${Date.now()}`, raw)
                } catch {}
            }
        }
    } catch {}
    const payload = value && typeof value === 'object' && !Array.isArray(value)
        ? { ...value, v: version }
        : value
    try {
        globalThis.localStorage?.setItem(key, JSON.stringify(payload))
        return true
    } catch {
        return false
    }
}

/** Aviso ante cambios de otra pestaña. Devuelve la función de desregistro. */
export function watchStorage(onChange) {
    if (typeof globalThis.addEventListener !== 'function')
        return () => {}
    const handler = event => {
        if (!event || typeof event.key !== 'string')
            return
        try { onChange?.(event.key, event.newValue, event.oldValue) } catch {}
    }
    globalThis.addEventListener('storage', handler)
    return () => globalThis.removeEventListener('storage', handler)
}

export default { registerSchema, getSchema, readVersioned, writeVersioned, readRaw, writeRaw, removeRaw, listRawKeys, watchStorage }
