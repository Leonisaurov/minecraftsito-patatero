const input = document.createElement('input');
input.type = 'file';
input.addEventListener('change', function() {
  const file = this.files[0];
  const reader = new FileReader();
  reader.addEventListener('load', function() {
    if (confirm(reader.result)) {
      try {
        let data = JSON.parse(reader.result);
        
        mapName = data.name;
        document.getElementsByTagName("title")[0].innerText = "Minecraftsito Patatero: " + mapName;
        wordType = data.wordType;
        map = data.map;
        cmdData = data.cmd;
        loadEntitys(data.entitys);
        blockData = data.block;
        xCam = data.camera[0];
        yCam = data.camera[1];
        xPlayer = data.player.x;
        yPlayer = data.player.y;
        playerOrientation = data.player.or;
        onHand(data.player.hand);
        fly = data.player.fly;
        xSelect = data.select[0];
        ySelect = data.select[1];
        variables = data.vars;
        let onMy = getMap(xPlayer, yPlayer);
        while (solids.indexOf(onMy) != -1) {
          yPlayer++;
          yCam++;
          onMy = getMap(xPlayer, yPlayer);
        }
        updateLook();
        updatePlayer();
        updateEntitys();
        
      } catch(e){
        alert(e);
      }
    }
  });
  reader.readAsText(file);
});

const loadEntitys = (en) => {
  entitys = [];
  for(let entity of en){
    eval(`entitys.push(${entity.innerenci}.load(entity)); `);
  }
}

const loadBlockData = (bD) => {
  blockData = {};
  for(let block in bD){
    eval(`blockData[block] = ${bD[block].type}.load(bD[block]);`)
  }
}

const load = () => {
  input.click();
}

document.body.appendChild(input);

//Descargar
const save = (name) => {
  const contenido = JSON.stringify({
    name: (name ? name : mapName),
    wordType:wordType,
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
    vars:variables
  });
  const blob = new Blob([contenido], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = (name ? name : (mapName!=""?mapName:'word'));
  link.innerText = 'Descargar archivo';

  //document.body.appendChild(link);
  link.click();
}

const download = (name, contenido) => {
  const blob = new Blob([contenido], { type: 'text/plain' });
  const url = URL.createObjectURL(blob);
  
  const link = document.createElement('a');
  link.href = url;
  link.download = (name ? name : (mapName != "" ? mapName : 'word'));
  link.innerText = 'Descargar archivo';
  
  //document.body.appendChild(link);
  link.click();
}