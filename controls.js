let up = document.getElementById("up");
let left = document.getElementById("left");
let right = document.getElementById("right");
let down = document.getElementById("down");
let center = document.getElementById("center");
let exe = document.getElementById("Exe");

let onFloor = true;

document.addEventListener("keydown", function(event) {
  switch(event.key){
    case "w":
      move("up");
      break;
    case "s":
      move("down");
      break;
    case "a":
      move("left")
      break;
    case "d":
      move("right")
      break;
    case "space":
    case " ":
    case "Enter":
    case "\n":
      move("center")
      break;
    case "E":
    case "e":
    case "/":
      move("Exe");
      break;
  }
});

up.onclick = function(){
  move(this.id)
};

left.onclick = function() {
  move(this.id)
};

right.onclick = function() {
  move(this.id)
};

down.onclick = function() {
  move(this.id)
};

center.onclick = function() {
  move(this.id);
};

exe.onclick = function() {
  move(this.id);
}

const move = type => {
  let rx = xPlayer - xCam + 2;
  let ry = yPlayer - yCam + 2;
  
  if (playerOrientation != type &&
  type != "center" && type != "Exe") {
    player.classList.remove(playerOrientation);
    player.classList.add(type);
    playerOrientation = type;
    xSelect = xPlayer;
    ySelect = yPlayer;
    switch(playerOrientation){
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
    return;
  }
  
  switch(type){
    case "up":
      if(solids.indexOf(getMap(xPlayer, yPlayer + 1)) != -1) return;
      if(!onFloor) return;
      if(ry > 2) yCam++;
      yPlayer++;
      if(transparent.indexOf(getMap(xPlayer, yPlayer - 1)) != -1){
        if(!fly)onFloor = false;
        setTimeout(gravity, 600);
      }
      break;
    case "down":
      if(solids.indexOf(getMap(xPlayer, yPlayer - 1)) != -1) return;
      if(ry < 2) yCam--;
      yPlayer--;
    break;
    case "right":
      if(solids.indexOf(getMap(xPlayer + 1, yPlayer)) != -1) return;
      if(rx > 2) xCam++;
      xPlayer++;
    break;
    case "left":
      if(solids.indexOf(getMap(xPlayer - 1, yPlayer)) != -1) return;
      if(rx < 2) xCam--;
      xPlayer--;
    break;
    case "center":
      action();
      break;
    case "Exe":
      let code = prompt("Introduce un comando");
      if(code == "/fly"){
        if(fly) fly = false;
        else fly = true;
        return;
      }
      if(code != null) {
        try {
          eval(code);
        } catch (e) {
          alert(e);
        }
      }
      return;
  }
  
  //console.log(playerOrientation)
  
  updateLook();
  if(type != "up") 
        setTimeout(gravity, 600);
}