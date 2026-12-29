/**
 * Garage: choose a car, buy upgrades, change its looks.
 */
import { CARS, PAINTS } from '../config/cars.js';
import { handlingOf } from '../config/handling.js';
import { LOOKS, UPGRADES, upgradeCost } from '../config/upgrades.js';
import { byId, element } from '../core/dom.js';
import { clamp } from '../core/math.js';
import { save, writeSave } from '../core/save.js';
import { game } from '../game/state.js';
import { toast } from './toast.js';
import { makeCarModel } from '../vehicles/car-model.js';
import { applyLooks, tuneSpec } from '../vehicles/tuning.js';

function spend(n) {
  if (save.cr < n) {
    game.sound.refuse();
    toast(`You need ${(n - save.cr).toLocaleString()} more CR`, 2);
    return false;
  }

  save.cr -= n;
  game.sound.purchase();
  return true;
}

const driveName = c =>
  c.drive >= 0.95 ? 'front-wheel drive' : c.drive < 0.12 ? 'rear-wheel drive' : 'all-wheel drive';

export function showGarage() {
  const c = CARS[game.garageIndex];
  const own = save.own.includes(c.id);
  const pt = save.paint[c.id] || PAINTS[(game.garageIndex * 5) % 12];
  const up = save.up[c.id] || {};
  const mod = { ...(save.mod[c.id] || {}), ...(game.tryingOn || {}) };

  const has = ((save.parts ||= {})[c.id] ||= []);

  if (!own) game.garageTab = 0;
  const t = tuneSpec(c, up, mod);
  game.scene.remove(game.player.g);
  game.player.g = makeCarModel(t, pt);
  applyLooks(game.player.g, t, mod, save.p2?.[c.id]);
  game.player.g.userData.dressed = 1;
  game.scene.add(game.player.g);
  game.player.v.setSpec(t);
  game.player.v.place(
    game.player.v.p.x,
    game.player.v.p.z,
    Math.atan2(game.player.v.fwd.x, game.player.v.fwd.z),
  );
  byId('gn').textContent = c.name;
  byId('gc').textContent =
    `${c.cls}, ${driveName(c)}. ${handlingOf(c).label}. You have ${save.cr.toLocaleString()} CR.`;
  byId('gcn').textContent = `${game.garageIndex + 1} of ${CARS.length}`;
  byId('gs').innerHTML = [
    ['Top speed', t.top / 165, c.top / 165],
    ['Power', t.hp / 3000, c.hp / 3000],
    ['Grip', (t.grip - 0.7) / 0.9, (c.grip - 0.7) / 0.9],
    ['Agility', (handlingOf(c).turn - 0.5) / 0.9, 0],
    ['Rain', (handlingOf(c).wet - 0.45) / 0.45, 0],
    ['Off-road', (c.loose || 1) - 0.4, 0],
  ]
    .map(
      ([a, b, d]) =>
        `<span>${a}</span><i><b class="gn" style="width:${clamp(b) * 100}%"></b><b style="width:${clamp(d || b) * 100}%"></b></i>`,
    )
    .join('');
  document.querySelectorAll('#gt button').forEach((b, i) => {
    b.classList.toggle('on', i === game.garageTab);
    b.disabled = i > 0 && !own;
    b.onclick = () => {
      game.garageTab = i;
      game.tryingOn = null;
      showGarage();
    };
  });
  const box = byId('gx');
  const top = box.scrollTop;

  box.replaceChildren();
  const sw = (cur, set) => {
    const w = element('div', 'row sws');
    for (const p of PAINTS) {
      const b = element('button', 'sw' + (p === cur ? ' on' : ''), undefined, () => set(p));
      b.style.background = p;
      b.setAttribute('aria-label', 'Paint ' + p);
      w.append(b);
    }

    return w;
  };

  if (game.garageTab === 0) {
    box.append(
      sw(pt, p => {
        save.paint[c.id] = p;
        writeSave();
        showGarage();
      }),
    );
  }

  if (game.garageTab === 1) {
    for (const [k, n, d] of UPGRADES) {
      const lv = up[k] || 0;
      const w = element('div', 'up');
      const m = element('div');

      m.append(element('b', '', n), element('span', '', d));
      const pips = element('i', 'pips');
      for (let i = 0; i < 3; i++) pips.append(element('u', i < lv ? 'on' : ''));
      const cost = upgradeCost(c, k, lv);
      const b = element('button', 'b', lv > 2 ? 'Full' : `${cost.toLocaleString()} CR`, () => {
        if (!spend(cost)) return;
        (save.up[c.id] ||= {})[k] = lv + 1;
        writeSave();
        showGarage();
      });

      b.disabled = lv > 2;
      b.classList.toggle('poor', lv < 3 && save.cr < cost);
      w.append(m, pips, b);
      box.append(w);
    }
  }

  if (game.garageTab === 2) {
    for (const [k, [n, opts]] of Object.entries(LOOKS)) {
      if (c.truck && k === 'wing') continue;
      const cur = mod[k] || 0;
      const w = element('div', 'lk');

      w.append(element('b', '', n));
      const rw = element('div', 'row');
      opts.forEach(([l, pr], i) => {
        const id = k + i;
        const free = !pr || has.includes(id);

        rw.append(
          element('button', 'b' + (i === cur ? ' on' : ''), free ? l : `${l} ${pr.toLocaleString()}`, () => {
            if (free) {
              (save.mod[c.id] ||= {})[k] = i;
              if (game.tryingOn) delete game.tryingOn[k];
              writeSave();
            } else if (game.tryingOn && game.tryingOn[k] === i) {
              if (spend(pr)) {
                has.push(id);
                (save.mod[c.id] ||= {})[k] = i;
                delete game.tryingOn[k];
                writeSave();
              }
            } else {
              game.tryingOn = { ...(game.tryingOn || {}), [k]: i };
              toast(`Trying it on. Press again to buy for ${pr.toLocaleString()} CR.`, 2.6);
            }

            showGarage();
          }),
        );
      });
      w.append(rw);
      if ((k === 'liv' && cur) || (k === 'fin' && cur === 4)) {
        w.append(
          sw(save.p2?.[c.id], p => {
            (save.p2 ||= {})[c.id] = p;
            writeSave();
            showGarage();
          }),
        );
      }

      box.append(w);
    }
  }

  box.scrollTop = top;
  const B = byId('gb');
  B.textContent = own ? 'Drive' : `Buy for ${c.price.toLocaleString()} CR`;
  B.disabled = !own && save.cr < c.price;
  B.style.opacity = B.disabled ? 0.5 : 1;
  document.querySelectorAll('.nav').forEach(b => b.classList.toggle('hide', game.garageTab > 0));
}
