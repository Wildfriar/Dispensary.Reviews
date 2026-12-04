// Shared region + per-state style config for Guides + Trails flows.
// Taxonomy and gradient colors match the user's 50-state design preview.

const REGIONS = {
  'new-england':         { name: 'New England',         states: ['CT','ME','MA','NH','RI','VT'],                       tagline: 'Boston, Providence, Burlington & the six-state corner.' },
  'mid-atlantic':        { name: 'Mid-Atlantic',        states: ['DC','DE','MD','NJ','NY','PA'],                       tagline: 'New York, Philadelphia, Baltimore, D.C. & the Atlantic cities.' },
  'southeast':           { name: 'Southeast',           states: ['AR','GA','KY','NC','SC','TN','VA','WV'],             tagline: 'Atlanta, Nashville, Charleston & the Appalachian South.' },
  'florida-gulf-coast':  { name: 'Florida & Gulf Coast',states: ['AL','FL','LA','MS','TX'],                            tagline: 'Miami, Austin, Houston, New Orleans & the Gulf Coast.' },
  'midwest-great-lakes': { name: 'Midwest & Great Lakes', states: ['IL','IN','IA','MI','MN','MO','OH','WI'],           tagline: 'Chicago, Detroit, Cleveland, Minneapolis & the Lakes.' },
  'great-plains':        { name: 'Great Plains',        states: ['KS','NE','ND','OK','SD'],                            tagline: 'Kansas City, Omaha & the heartland prairies.' },
  'southwest':           { name: 'Southwest',           states: ['AZ','NM','NV','UT'],                                 tagline: 'Phoenix, Las Vegas, Albuquerque, Salt Lake.' },
  'rocky-mountains':     { name: 'Rocky Mountains',     states: ['CO','ID','MT','WY'],                                 tagline: 'Denver, Boise, Bozeman & the high Rockies.' },
  'pacific-northwest':   { name: 'Pacific Northwest',   states: ['OR','WA'],                                           tagline: 'Portland, Seattle, the Cascades & the coast.' },
  'california-coast':    { name: 'California Coast',    states: ['CA'],                                                tagline: 'Los Angeles, San Francisco, San Diego, Oakland & more.' },
  'alaska-hawaii':       { name: 'Alaska & Hawaiʻi', states: ['AK','HI'],                                         tagline: 'Alaska and Hawaiʻi.' },
};

// Per-state gradient colors from the user's 50-state design preview.
const STATE_STYLE = {
 AL:['#555337','#2D2D20','#ffffff'], AK:['#087984','#005560','#ffffff'], AZ:['#FFC923','#F2AC00','#202018'], AR:['#555337','#2D2D20','#ffffff'],
 CA:['#555337','#2D2D20','#ffffff'], CO:['#FFC923','#F2AC00','#202018'], CT:['#087984','#005560','#ffffff'], DE:['#1255A0','#073367','#ffffff'],
 FL:['#087984','#005560','#ffffff'], GA:['#087984','#005560','#ffffff'], HI:['#FFC923','#F2AC00','#202018'], ID:['#1255A0','#073367','#ffffff'],
 IL:['#087984','#005560','#ffffff'], IN:['#FFC923','#F2AC00','#202018'], IA:['#1255A0','#073367','#ffffff'], KS:['#087984','#005560','#ffffff'],
 KY:['#FFC923','#F2AC00','#202018'], LA:['#FFC923','#F2AC00','#202018'], ME:['#FFC923','#F2AC00','#202018'], MD:['#555337','#2D2D20','#ffffff'],
 MA:['#1255A0','#073367','#ffffff'], MI:['#555337','#2D2D20','#ffffff'], MN:['#087984','#005560','#ffffff'], MS:['#1255A0','#073367','#ffffff'],
 MO:['#FFC923','#F2AC00','#202018'], MT:['#555337','#2D2D20','#ffffff'], NE:['#FFC923','#F2AC00','#202018'], NV:['#555337','#2D2D20','#ffffff'],
 NH:['#555337','#2D2D20','#ffffff'], NJ:['#087984','#005560','#ffffff'], NM:['#1255A0','#073367','#ffffff'], NY:['#FFC923','#F2AC00','#202018'],
 NC:['#1255A0','#073367','#ffffff'], ND:['#1255A0','#073367','#ffffff'], OH:['#1255A0','#073367','#ffffff'], OK:['#555337','#2D2D20','#ffffff'],
 OR:['#FFC923','#F2AC00','#202018'], PA:['#1255A0','#073367','#ffffff'], RI:['#087984','#005560','#ffffff'], SC:['#555337','#2D2D20','#ffffff'],
 SD:['#087984','#005560','#ffffff'], TN:['#087984','#005560','#ffffff'], TX:['#555337','#2D2D20','#ffffff'], UT:['#087984','#005560','#ffffff'],
 VT:['#FFC923','#F2AC00','#202018'], VA:['#FFC923','#F2AC00','#202018'], WA:['#1255A0','#073367','#ffffff'], WV:['#1255A0','#073367','#ffffff'],
 WI:['#555337','#2D2D20','#ffffff'], WY:['#087984','#005560','#ffffff'], DC:['#1255A0','#073367','#ffffff'],
};

module.exports = { REGIONS, STATE_STYLE };
