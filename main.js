let map = {};
const solids = ["tierra", "pasto", "trabajo", "cobblestone", "tronco", "hojas", "command", "tnt"];
const translucid = ["ladder", "tienda"];
const transparent = ["air", "flor", "tnt-active", "trigo", "trigo-2", "trigo-3", "trigo-4"];
const outExplocion = ["command", "bedrock"];
const blocksInData = ["trigo", "trigo-2", "trigo-3"];
const vista = [];
const pantalla = document.getElementById("pantalla");
const cords = document.getElementById("cords");
const inventory = document.getElementById("inventory");

let xCam = 0,
  yCam = 0;
let xPlayer = 0,
  yPlayer = 0;

let player;
let playerOrientation = "right";

let xSelect, ySelect;

let select = "flor";
let fly = false;
let cmdData = {};
let entitys = [];
let blockData = {};

//planum, flat, montain
let wordType = "planum";

let variables = {};

let mapName = "";

const main = ev => {
  for (let y = 0; y < 5; y++) {
    let row = [];
    for (let x = 0; x < 5; x++) {
      let block = makeCell(`
      <div class="space">
        <img src="accets/air.png" class="block">
      </div>
      `);
      row.push(block);
      pantalla.appendChild(block);
    }
    vista.push(row);
  }

  player = makeCell(`
  <img src="accets/steve.png" class="player">
  `);

  player.classList.add("right");
  player.classList.remove("left");

  let onMy = getMap(xPlayer, yPlayer);
  while (solids.indexOf(onMy) != -1) {
    yPlayer++;
    yCam++;
    onMy = getMap(xPlayer, yPlayer);
  }

  updateLook();
  setInterval(eventsLoop, 500);
  loadMapsList();
}

const eventsLoop = () => {
  for (let block in blockData) {
    blockData[block].act();
  }

  for (let entity of entitys) {
    entity.act();
    console.log(entity.live)
  }

  updateEntitys();

  for (let cmd in cmdData) {
    let code = cmdData[cmd];
    let xpos = parseInt(cmd.substring(0, cmd.indexOf(":")));
    let ypos = parseInt(cmd.substr(cmd.indexOf(":") + 1))
    if (code == "/fly") {
      fly = true;
      continue;
    }
    if (cmdData[cmd + "ifE"] == true) continue;
    try {
      eval(code);
    } catch (e) {
      cmdData[cmd + "ifE"] = true;
      alert(e);
    }
  }
}

const updateEntitys = () => {
  let mobs = document.getElementsByClassName("entity");
  for (let entity of mobs) {
    entity.parentNode.removeChild(entity);
  }

  for (let entity of entitys) {
    let rx = entity.x - xCam + 2;
    let ry = yCam - entity.y + 2;

    if (rx < 0 && rx > 4 && ry < 0 && ry > 4) continue;

    vista[ry][rx].appendChild(makeCell(`
      <img src="accets/${entity.type}.png" class="entity">`))
  }
};

const updateLook = () => {
  for (let y = -2; y < 7; y++) {
    for (let x = -2; x < 7; x++) {
      if (y < 0 || y > 4 || x < 0 || x > 4) {
        getMap(xCam - 2 + x, yCam + 2 - y);
        continue;
      }
      let layers = vista[y][x].children;
      let block;
      for (let chill of layers) {
        if (!chill.classList.contains("block"))
          continue;
        block = chill;
        break;
      }
      if (block) {
        block.src = `accets/${getMap(xCam - 2 + x, yCam + 2 - y)}.png`;
      } else {
        console.log("non")
      }
    }
  }

  updatePlayer();

  xSelect = xPlayer;
  ySelect = yPlayer;
  switch (playerOrientation) {
    case "right":
      xSelect++;
      break;
    case "left":
      xSelect--;
      break;
    case "up":
      ySelect++;
      break;
    case "down":
      ySelect--;
      break;
  }
  selectLayer(xSelect, ySelect);

  cords.innerText = `x:${xPlayer} y:${yPlayer}`;
};

const updatePlayer = () => {
  let rx = xPlayer - xCam + 2;
  let ry = yCam - yPlayer + 2;

  let lplayer = document.getElementsByClassName("player");
  for (let p of lplayer) {
    p.parentNode.removeChild(p);
  }
  if (!((rx > -1 && rx < 5) && (ry > -1 && ry < 5))) return;

  let layer = vista[ry][rx];
  layer.appendChild(player)
};

const selectLayer = (x, y) => {
  let rx = x - xCam + 2;
  let ry = yCam - y + 2;

  let selectes = document.getElementsByClassName("select");
  for (let s of selectes) {
    s.classList.remove("select");
  }

  if (!((rx > -1 && rx < 5) && (ry > -1 && ry < 5))) return;

  vista[ry][rx].classList.add("select");
}

const copyCommand = (code) => {
  const textarea = document.createElement("textarea");
  textarea.value = code;
  document.body.appendChild(textarea);

  // Selecciona el texto del textarea
  textarea.select();
  textarea.setSelectionRange(0, textarea.value.length);

  // Ejecuta el comando de copiado
  document.execCommand("copy");

  // Elimina el textarea temporal
  document.body.removeChild(textarea);

  navigator.clipboard.writeText(code)
    .then(function() {
      // Éxito: el texto se ha copiado correctamente
      alert("Texto copiado al portapapeles: " + textToCopy);
    })
    .catch(function(error) {
      // Error: no se pudo copiar el texto
      console.error("Error al copiar al portapapeles: ", error);
    });
};

const getMapsInfo = (page = 0, pr) => {
  let text = "";

  for (let i = 0 + page * pr; i < pr + page * pr; i++) {
    if (!listMap[i]) break;
    text += (i - page * pr + 1) + ") " + listMap[i].name + "\n";
  }

  return text;
}

const getCommandsInfo = (page = 0, pr) => {
  let text = "";

  for (let i = 0 + page * pr; i < pr + page * pr; i++) {
    if (!listCommand[i]) break;
    text += (i - page * pr + 1) + ") " + listCommand[i].title + "\n";
  }

  return text;
}

const showCommands = (page = 0) => {
  let d = prompt(`Selecciona una accion
    (${page > 0? "Anterior, " : ""}Info [ID], Publicar, Siguiente, Exit)\n
    ${getCommandsInfo(page, 3)}`);

  if (d == undefined) return;

  let acmove = d.split(" ");

  switch (acmove[0].toLowerCase()) {
    case "anterior":
    case "a":
      showCommands(page > 0 ? page - 1 : 0);
      break;
    case "info":
    case "i":
      let d = confirm("¿Quieres copearlo?\n\tDescripcion:\n" + listCommand[acmove[1] - 1].descripcion);

      if (d) {
        copyCommand(listCommand[acmove[1] - 1 + page * 3].contenido);
      }
      break;
    case "publicar":
    case "p":
      const contenido = prompt("¿Cual es el comando?");

      if (!contenido || contenido == "") return;

      let title = prompt("Añade un titulo") || "New Command";

      let descripcion = prompt("Añade una descripción");

      db.ref("comandos/").push().set({
        title,
        contenido,
        descripcion
      });
      break;
    case "siguiente":
    case "s":

      showCommands(page + 1);
      break;
    case "refresh":
    case "r":
      loadCommandsList();
    case "exit":
    case "e":
      return;
  }
};

const showMaps = (page = 0) => {
  let d = prompt(`Selecciona una accion
  (${page > 0? "Anterior, " : ""}Info [ID], Publicar, Siguiente, Exit)\n
  ${getMapsInfo(page, 3)}`);

  if (d == undefined) return;

  let acmove = d.split(" ");

  switch (acmove[0].toLowerCase()) {
    case "anterior":
    case "a":
      showMaps(page > 0 ? page - 1 : 0);
      break;
    case "info":
    case "i":
      let d = confirm("¿Quieres descargarlo?\n\tDescripcion:\n" + listMap[acmove[1] - 1].descripcion);

      if (d) {
        download(listMap[acmove[1] - 1 + page * 3].name, listMap[acmove[1] - 1 + page * 3].contenido);
      }
      break;
    case "publicar":
    case "p":
      if (confirm("¿Este mundo?")) {
        const contenido = JSON.stringify({
          name: (name ? name : mapName),
          wordType: wordType,
          map: map,
          cmd: cmdData,
          entitys: entitys,
          block: blockData,
          camera: [xCam, yCam],
          player: {
            x: xPlayer,
            y: yPlayer,
            or: playerOrientation,
            hand: select,
            fly: fly
          },
          select: [xSelect, ySelect],
          vars: variables
        });

        let descripcion = prompt("Añade una descripción");

        db.ref("mundos/").push().set({
          name: mapName || "Mi mundo",
          contenido,
          descripcion
        });
      }
      break;
    case "siguiente":
    case "s":

      showMaps(page + 1);
      break;
    case "refresh":
    case "r":
      loadMapsList();
    case "exit":
    case "e":
      return;
  }
}

const openStore = () => {
  while (true) {
    alert("Hola, bienvenido a la tienda!");

    let p = prompt("¿Qué quieres buscar? \n (Comandos|Mapas)");

    if (p.toLowerCase() == "comandos" || p.toLowerCase() == "c") {
      showCommands();
    } else if (p.toLowerCase() == "mapas" || p.toLowerCase() == "m") {
      showMaps();
    } else {
      alert("No reconosco esa seccion");
    }

    alert("Sí, me dio hueva hacer una interfaz, jaja");
    return;
  }
};

const onHand = (item) => {
  select = item;
  let slot = document.getElementById("slot1");
  let img = slot.firstElementChild;
  img.src = `accets/${item}.png`;
}

const gravity = () => {
  if (fly) {
    updateLook();
    return;
  }
  let ry = yPlayer - yCam + 2;

  if (transparent.indexOf(getMap(xPlayer, yPlayer - 1)) == -1 || getMap(xPlayer, yPlayer) == "ladder") return (onFloor = true);
  if (ry < 2) yCam--;
  yPlayer--;
  updateLook();
  if (transparent.indexOf(getMap(xPlayer, yPlayer - 1)) != -1) {
    setTimeout(gravity, 600);
  } else onFloor = true;
};

const explode = (x, y, pow) => {
  let ansor = 0;
  let top = false;
  for (let yP = y - pow; yP < y + pow + 1; yP++) {
    for (let xP = x - ansor; xP < x + ansor + 1; xP++) {
      let ex = getMap(xP, yP) == "tnt";
      if (outExplocion.indexOf(getMap(xP, yP)) == -1) setMap(xP, yP, "air");
      if (ex) explode(xP, yP, pow)

      console.log(`x:${xP} y:${yP}; ${pow}`);
    }
    if (ansor == pow) top = true;
    if (top) ansor--;
    else ansor++;
  }
  updateLook();
};

const action = () => {
  if (getSelect() == "air") {
    if (select == "trigo") {
      blockData[xSelect + ":" + ySelect] = new Trigo(xSelect, ySelect);
    }
    putBlock(select);
    return;
  }

  if (playerOrientation == "down") {
    if (getMap(xPlayer, yPlayer) == "tienda") {
      openStore();
      return;
    }
  }

  while (getSelect() == "command") {
    if (confirm("¿Destruir Bloque?")) {
      cmdData = deletProp(cmdData, xSelect + ":" + ySelect);
      break;
    }
    let cmd = prompt("Ingresa un comando", (cmdData[xSelect + ":" + yPlayer] == undefined ? "" : cmdData[xSelect + ":" + yPlayer]));
    if (cmd != null) {
      cmdData[xSelect + ":" + yPlayer] = cmd;
      cmdData[xSelect + ":" + yPlayer + "ifE"] = false;
    }
    return;
  }

  if (getSelect() == "tnt" &&
    confirm("¿Kabum?"))
    entitys.push(new Tnt(xSelect, ySelect, 3));

  if (blocksInData.indexOf(getSelect()) != -1) {
    blockData[xSelect + ":" + ySelect].death();
  }

  putBlock("air");
};

const setCommand = (cmd) => {
  cmdData[xSelect + ":" + yPlayer] = cmd;
};

const getCommand = (x, y) => {
  return cmdData[x + ":" + y];
};

const clone = (x, y, xTo, yTo) => {
  let sType = getMap(x, y)
  setMap(xTo, yTo, sType);
  if (sType == "command") {
    cmdData[xTo + ":" + yTo] = getCommand(x, y);
  }
  updateLook();
};

const putBlock = (type) => {
  setMap(xSelect, ySelect, type);
};

const getSelect = () => {
  return getMap(xSelect, ySelect);
}

const getMap = (x, y) => {
  if (!map[x]) map[x] = {};
  if (!map[x][y]) map[x][y] = generate(x, y);
  return map[x][y];
};

const setMap = (x, y, key) => {
  if (!map[x]) map[x] = {};
  if (map[x][y] == "command") cmdData = deletProp(cmdData, x + ":" + y);
  map[x][y] = key;
}

const stringToNumber = (str) => {
  const numbers = [];

  for (let i = 0; i < str.length; i++) {
    const charCode = str.charCodeAt(i);
    numbers.push(charCode);
  }

  const numberString = numbers.join('');
  const result = parseFloat(numberString);

  return result;
}

const generateSeed = () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const seedLength = 25;
  let seed = '';

  const timestamp = Date.now().toString();
  for (let i = 0; i < seedLength; i++) {
    const randomIndex = Math.floor(Math.random() * alphabet.length);
    const char = alphabet.charAt(randomIndex);
    seed += char;
  }

  return seed;
}


let mapAltitud = new SimplexNoise(stringToNumber(prompt("Escribe una semilla", generateSeed())));

let planeC = 0;
let planeL = 0;

let suavisado = 100;

const generate = (x, y) => {
  if (wordType == "flat") return basicGen(x, y);
  suavisado = (wordType == "planum" ? 100 : 25);
  let value = Math.floor(mapAltitud.noise2D(x / suavisado, 0) * (wordType == "planum" ? 15 : 25)) + (wordType == "planum" ? 35 : 30);

  //console.log(`x:${x} y:${y}; ${value}`)
  if (y > value) return "air";
  if (y == value) {
    if (planeL == value)
      planeC++;
    else {
      planeL = value;
      planeC = 0;
    }
    if (planeC >= 5) {
      let rx = x;
      if (playerOrientation == "right") rx += 2;
      else if (playerOrientation == "left") rx -= 2;
      let rAltitud = Math.floor(mapAltitud.noise2D(rx / suavisado, 0) * (wordType == "planum" ? 15 : 25)) + (wordType == "planum" ? 35 : 30);
      setStructure(rx, rAltitud + 1);
      planeC = 0;
      updateLook();
    }
    return "pasto";
  }
  if (y + 9 > value) return "tierra";
  if (y >= 0) return "cobblestone";
  return "air";
};

const newW = (type, name) => {
  wordType = (type ? type : "planum");
  mapName = (name ? name : "");
  map = {};
  entity = [];
  blockData = {};
  xPlayer = 0;
  yPlayer = 0;
  xCam = 0;
  yCam = 0;
  playerOrientation = "right";

  xSelect, ySelect;

  select = "flor";
  fly = false;
  variables = {};
  mapAltitud = new SimplexNoise(stringToNumber(prompt("Escribe una semilla", generateSeed())));

  let onMy = getMap(xPlayer, yPlayer);
  while (solids.indexOf(onMy) != -1) {
    yPlayer++;
    yCam++;
    onMy = getMap(xPlayer, yPlayer);
  }

  updateLook();
};

const basicGen = (x, y) => {
  if (y > 7) return "air";
  if (y > 6) return "pasto";
  if (y > 4) return "tierra";
  if (y > -1) return "cobblestone";
  return "air";
};

const setStructure = (x, y) => {
  setMap(x, y, "tronco");
  setMap(x, y + 1, "tronco");
  setMap(x + 1, y + 1, "hojas");
  setMap(x - 1, y + 1, "hojas");
  setMap(x, y + 2, "hojas");
};

const makeCell = (code) => {
  let divLayer = document.createElement("div");
  divLayer.innerHTML += code;
  return divLayer.children[0];
}

const deletProp = (objeto, propiedad) => {
  const nuevoObjeto = Object.assign({}, objeto);
  delete nuevoObjeto[propiedad];
  return nuevoObjeto;
}

loadCommandsList();
loadMapsList();
main();