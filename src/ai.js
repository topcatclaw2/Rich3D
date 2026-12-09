import {
  TILES,LEGAL_TELEPORT_POSITIONS,ownLots,canUseSkillCard,canBuild,
  propertyPrice,inflationAmount,buildCost,skillCardById
} from './game.js';

export function chooseAiSkillAction(game){
 const player=game.players[game.turn];
 if(!player||player.skillUsedThisTurn||game.pendingSkill||game.skillOverflow)return null;
 const opponents=game.players.filter(candidate=>candidate.id!==player.id&&!candidate.bankrupt);
 const target=opponents[0];
 const slowTarget=opponents.find(candidate=>candidate.slowTurns===0);
 const stayTarget=opponents.find(candidate=>candidate.stayTurns===0);
 const own=ownLots(game,player.id);
 const opponentLot=TILES.find(tile=>tile.type==='property'&&game.lots[tile.id]?.owner!==undefined&&game.lots[tile.id].owner!==player.id&&!game.players[game.lots[tile.id].owner]?.bankrupt);
 const opponentBuildingLot=TILES.find(tile=>tile.type==='property'&&game.lots[tile.id]?.level>0&&game.lots[tile.id].owner!==player.id&&!game.players[game.lots[tile.id].owner]?.bankrupt);
 const hand=player.skillHand,has=id=>hand.includes(id),pick=action=>canUseSkillCard(game,action)?action:null;
 if(player.cash<7000&&has('subsidy'))return pick({type:'USE_SKILL_CARD',cardId:'subsidy'});
 if(player.cash<9000&&has('rent-shield'))return pick({type:'USE_SKILL_CARD',cardId:'rent-shield'});
 if(player.jail&&has('get-out'))return pick({type:'USE_SKILL_CARD',cardId:'get-out'});
 if(slowTarget&&has('slow'))return pick({type:'USE_SKILL_CARD',cardId:'slow',targetId:slowTarget.id});
 if(stayTarget&&has('stay'))return pick({type:'USE_SKILL_CARD',cardId:'stay',targetId:stayTarget.id});
 if(opponents.length&&has('trap'))return pick({type:'USE_SKILL_CARD',cardId:'trap',targetId:target.id});
 if(opponentBuildingLot&&has('demolish'))return pick({type:'USE_SKILL_CARD',cardId:'demolish',targetLotId:opponentBuildingLot.id});
 if(opponents.length&&has('teleport')){const destination=LEGAL_TELEPORT_POSITIONS.find(id=>id!==target.pos&&TILES[id].type==='property')??0;return pick({type:'USE_SKILL_CARD',cardId:'teleport',targetId:target.id,targetPosition:destination});}
 if(opponents.length&&has('position-swap'))return pick({type:'USE_SKILL_CARD',cardId:'position-swap',targetId:target.id});
 if(own.length&&has('rent-double'))return pick({type:'USE_SKILL_CARD',cardId:'rent-double'});
 if(own.length&&opponentLot&&has('land-swap'))return pick({type:'USE_SKILL_CARD',cardId:'land-swap',ownLotId:own[0].id,targetLotId:opponentLot.id});
 if(own.length&&opponentLot&&has('building-swap'))return pick({type:'USE_SKILL_CARD',cardId:'building-swap',ownLotId:own[0].id,targetLotId:opponentLot.id});
 if(has('birthday')&&opponents.length)return pick({type:'USE_SKILL_CARD',cardId:'birthday'});
 return null;
}

export function chooseAiTurnAction(game){
 const player=game.players[game.turn];
 if(!player||player.human||player.bankrupt)return null;
 if(game.pendingSkill||game.skillOverflow)return null;
 if(game.stage==='ready')return chooseAiSkillAction(game)||{type:'ROLL'};
 if(game.stage==='decision')return {type:player.cash>propertyPrice(game,TILES[player.pos])+inflationAmount(game,1800)?'BUY':'SKIP'};
 if(game.stage==='end'){
  const lot=ownLots(game,player.id).find(tile=>canBuild(game,tile.id,player.id)&&player.cash>buildCost(tile,game)+inflationAmount(game,2500));
  return lot?{type:'BUILD',id:lot.id}:{type:'NEXT'};
 }
 return null;
}

export function chooseAiOverflowAction(game){
 const overflow=game.skillOverflow,player=overflow&&game.players[overflow.playerId];
 if(!player||player.human||!player.skillHand?.length)return null;
 return {type:'RESOLVE_SKILL_OVERFLOW',cardId:player.skillHand.at(-1)};
}

export function chooseAiReaction(game){
 const pending=game.pendingSkill,target=pending&&game.players[pending.targetId];
 if(!target||target.human)return null;
 const card=skillCardById(pending.cardId);
 const response=target.skillHand.includes('counter')?'counter':target.skillHand.includes('reflect')&&card?.target==='player'?'reflect':target.skillHand.includes('revenge')&&card?.revengeable?'revenge':'pass';
 return {type:'RESPOND_SKILL',playerId:target.id,response};
}
