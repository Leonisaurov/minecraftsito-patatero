// Shim para el menú: expone el loader y la API de mods con el nombre que espera `main.js`.
export { loader as mods, loader as default } from '../mods/loader.js'
export * from '../mods/api.js'
