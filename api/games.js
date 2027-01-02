// Vercel Serverless Function: MONKEY BAR Arcade Games Hub
// Supports: squares, pickem, ou, survivor, hilow, tune, keno, polls, derby, wheel
// Zero npm dependencies. Uses Upstash Redis / Vercel KV REST API automatically when
// KV_REST_API_URL+KV_REST_API_TOKEN (or UPSTASH_REDIS_REST_URL+TOKEN) are set,
// with warm in-memory fallback + TV hostPlayers backup recovery.

const ROOM_TTL_SEC = 86400;
const MAX_PLAYERS = 80;
const ALLOWED_GAMES = ['squares', 'pickem', 'ou', 'survivor', 'hilow', 'tune', 'keno', 'polls', 'derby', 'wheel'];
const ALLOWED_AVATARS = ['🏈', '🏀', '⚾', '🏒', '🍺', '🔥', '👑', '🐂', '🎯', '⚡', '🏆', '🦅', '🐺', '🎲', '⭐', '🥊'];

const HILOW_CATS = [
    { id: 'all', label: 'All Sports' },
    { id: 'nfl', label: 'NFL' },
    { id: 'nba', label: 'NBA' },
    { id: 'mlb', label: 'MLB' },
    { id: 'nhl', label: 'NHL' },
    { id: 'records', label: 'Titles & Rings' },
    { id: 'chicago', label: 'Chicago Legends' },
    { id: 'fun', label: 'Pop & Wild' }
];

const HILOW_DECK = [
    // MLB (8)
    { id: 'hr_sosa', sport: 'mlb', cat: 'MLB CAREER HR', unit: 'HR', left: { name: 'Sammy Sosa', sub: 'CHC • 1989–2007', val: 609, badge: 'CHC', color: '#0e3386' }, right: { name: 'Ken Griffey Jr.', sub: 'SEA/CIN • 1989–2010', val: 630, badge: 'SEA', color: '#005c5c' }, fact: 'Griffey hit 630 HR despite missing massive chunks of his 30s to injury.' },
    { id: 'hr_ruth', sport: 'mlb', cat: 'MLB CAREER HR', unit: 'HR', left: { name: 'Babe Ruth', sub: 'NYY • 1914–1935', val: 714, badge: 'NYY', color: '#132448' }, right: { name: 'Albert Pujols', sub: 'STL/LAA • 2001–2022', val: 703, badge: 'STL', color: '#c41e3a' }, fact: 'Pujols joined the 700-HR club in his final season, finishing 11 shy of Ruth.' },
    { id: 'hr_thomas', sport: 'mlb', cat: 'MLB CAREER HR', unit: 'HR', left: { name: 'Frank Thomas', sub: 'CWS • 1990–2008', val: 521, badge: 'CWS', color: '#27251f' }, right: { name: 'David Ortiz', sub: 'BOS • 1997–2016', val: 541, badge: 'BOS', color: '#bd3039' }, fact: 'Big Papi cleared The Big Hurt by exactly 20 career home runs.' },
    { id: 'hr_aroid', sport: 'mlb', cat: 'MLB CAREER HR', unit: 'HR', left: { name: 'Alex Rodriguez', sub: 'SEA/TEX/NYY', val: 696, badge: 'NYY', color: '#132448' }, right: { name: 'Willie Mays', sub: 'NYG/SF • 1951–1973', val: 660, badge: 'SF', color: '#fd5a1e' }, fact: 'Say Hey Kid finished 36 behind A-Rod — while also winning 12 Gold Gloves.' },
    { id: 'mlb_hits', sport: 'mlb', cat: 'MLB CAREER HITS', unit: 'HITS', left: { name: 'Derek Jeter', sub: 'NYY • 1995–2014', val: 3465, badge: 'NYY', color: '#132448' }, right: { name: 'Ichiro Suzuki', sub: 'MLB Only • 2001–2019', val: 3089, badge: 'SEA', color: '#005c5c' }, fact: 'Add Ichiro’s 1,278 hits in Japan and he has 4,367 professional hits!' },
    { id: 'mlb_so', sport: 'mlb', cat: 'MLB STRIKEOUTS', unit: 'SO', left: { name: 'Randy Johnson', sub: '1988–2009', val: 4875, badge: 'ARI', color: '#a71930' }, right: { name: 'Roger Clemens', sub: '1984–2007', val: 4672, badge: 'BOS', color: '#bd3039' }, fact: 'The Big Unit ranks #2 all-time behind Nolan Ryan’s untouchable 5,714.' },
    { id: 'mlb_sb', sport: 'mlb', cat: 'MLB STOLEN BASES', unit: 'SB', left: { name: 'Rickey Henderson', sub: 'All-Time #1', val: 1406, badge: 'OAK', color: '#003831' }, right: { name: 'Lou Brock', sub: 'CHC/STL • 1961–1979', val: 938, badge: 'STL', color: '#c41e3a' }, fact: 'Rickey stole 468 MORE bases than #2 Lou Brock — a gap bigger than most careers!' },
    { id: 'mlb_wins', sport: 'mlb', cat: 'MLB PITCHING WINS', unit: 'WINS', left: { name: 'Greg Maddux', sub: 'CHC/ATL • 1986–2008', val: 355, badge: 'ATL', color: '#ce1141' }, right: { name: 'Nolan Ryan', sub: '1966–1993', val: 324, badge: 'TEX', color: '#003278' }, fact: 'Maddux won 31 more games than Ryan despite throwing far fewer innings.' },

    // NBA (8)
    { id: 'nba_mj', sport: 'nba', cat: 'NBA CAREER PTS', unit: 'PTS', left: { name: 'Michael Jordan', sub: 'CHI • 15 Seasons', val: 32292, badge: 'CHI', color: '#ce1141' }, right: { name: 'Kobe Bryant', sub: 'LAL • 20 Seasons', val: 33643, badge: 'LAL', color: '#552583' }, fact: 'Kobe passed MJ in 2014 — though MJ holds the #1 PPG average (30.1).' },
    { id: 'nba_pip', sport: 'nba', cat: 'NBA CAREER PTS', unit: 'PTS', left: { name: 'Scottie Pippen', sub: 'CHI • 17 Seasons', val: 18940, badge: 'CHI', color: '#ce1141' }, right: { name: 'Charles Barkley', sub: 'PHI/PHX/HOU', val: 23757, badge: 'PHX', color: '#e56020' }, fact: 'Sir Charles outscored Pippen by 4,817 — but Pippen has 6 more rings.' },
    { id: 'nba_curry', sport: 'nba', cat: 'NBA CAREER 3PM', unit: '3PM', left: { name: 'Ray Allen', sub: 'MIL/BOS/MIA', val: 2973, badge: 'BOS', color: '#007a33' }, right: { name: 'Stephen Curry', sub: 'GSW • Active Leader', val: 3900, badge: 'GSW', color: '#1d428a' }, fact: 'Curry shattered Allen’s record in 2021 and is closing in on 4,000+ threes.' },
    { id: 'nba_reb', sport: 'nba', cat: 'NBA CAREER REBOUNDS', unit: 'REB', left: { name: 'Wilt Chamberlain', sub: '1959–1973', val: 23924, badge: 'PHI', color: '#006bb6' }, right: { name: 'Bill Russell', sub: 'BOS • 1956–1969', val: 21620, badge: 'BOS', color: '#007a33' }, fact: 'Wilt edges Russell by 2,304 boards — #1 and #2 all-time by a mile!' },
    { id: 'nba_ast', sport: 'nba', cat: 'NBA CAREER ASSISTS', unit: 'AST', left: { name: 'Magic Johnson', sub: 'LAL • 13 Seasons', val: 10141, badge: 'LAL', color: '#552583' }, right: { name: 'Jason Kidd', sub: 'DAL/NJN/PHX', val: 12091, badge: 'DAL', color: '#00538c' }, fact: 'Kidd played 6 more seasons, racking up nearly 2,000 more total dimes.' },
    { id: 'nba_blk', sport: 'nba', cat: 'NBA CAREER BLOCKS', unit: 'BLK', left: { name: 'Hakeem Olajuwon', sub: 'HOU/TOR', val: 3830, badge: 'HOU', color: '#ce1141' }, right: { name: 'Dikembe Mutombo', sub: 'DEN/ATL/HOU', val: 3289, badge: 'ATL', color: '#e03a3e' }, fact: 'The Dream leads all-time blocks by 541 over Dikembe’s finger wag.' },
    { id: 'nba_ppg', sport: 'nba', cat: 'NBA SINGLE-GAME HIGH', unit: 'PTS', left: { name: 'Kobe Bryant', sub: 'vs TOR • 2006', val: 81, badge: 'LAL', color: '#552583' }, right: { name: 'Devin Booker', sub: 'vs BOS • 2017', val: 70, badge: 'PHX', color: '#e56020' }, fact: 'Booker dropped 70 at age 20 — 11 shy of Kobe’s legendary 81-point night.' },
    { id: 'nba_steals', sport: 'nba', cat: 'NBA CAREER STEALS', unit: 'STL', left: { name: 'John Stockton', sub: 'UTA • All-Time #1', val: 3265, badge: 'UTA', color: '#002b5c' }, right: { name: 'Michael Jordan', sub: 'CHI/WAS', val: 2514, badge: 'CHI', color: '#ce1141' }, fact: 'Stockton holds the all-time NBA records in BOTH assists AND steals.' },

    // NFL (8)
    { id: 'nfl_payton', sport: 'nfl', cat: 'NFL RUSH YARDS', unit: 'YDS', left: { name: 'Walter Payton', sub: 'CHI • 1975–1987', val: 16726, badge: 'CHI', color: '#c83803' }, right: { name: 'Barry Sanders', sub: 'DET • 1989–1998', val: 15269, badge: 'DET', color: '#0076b6' }, fact: 'Sweetness finished 1,457 yards ahead of Barry — who retired at age 30!' },
    { id: 'nfl_brady', sport: 'nfl', cat: 'NFL PASSING TD', unit: 'TD', left: { name: 'Peyton Manning', sub: 'IND/DEN', val: 539, badge: 'IND', color: '#002c5f' }, right: { name: 'Tom Brady', sub: 'NE/TB • Regular Season', val: 649, badge: 'NE', color: '#002244' }, fact: 'Brady threw 110 more regular-season TDs than Manning — plus 88 in playoffs!' },
    { id: 'nfl_rice', sport: 'nfl', cat: 'NFL RECEIVING YDS', unit: 'YDS', left: { name: 'Randy Moss', sub: 'MIN/NE/OAK', val: 15292, badge: 'MIN', color: '#4f2683' }, right: { name: 'Larry Fitzgerald', sub: 'ARI • 2004–2020', val: 17492, badge: 'ARI', color: '#97233f' }, fact: 'Fitzgerald sits #2 all-time behind Jerry Rice’s 22,895 receiving yards.' },
    { id: 'nfl_sacks', sport: 'nfl', cat: 'NFL CAREER SACKS', unit: 'SACKS', left: { name: 'Bruce Smith', sub: 'BUF/WAS • #1 All-Time', val: 200, badge: 'BUF', color: '#00338d' }, right: { name: 'Reggie White', sub: 'PHI/GB/CAR', val: 198, badge: 'GB', color: '#203731' }, fact: 'Only 2 sacks separate the two greatest defensive ends in NFL history.' },
    { id: 'nfl_int', sport: 'nfl', cat: 'NFL CAREER PASS YDS', unit: 'YDS', left: { name: 'Drew Brees', sub: 'SD/NO • 2001–2020', val: 80358, badge: 'NO', color: '#d3bc8d' }, right: { name: 'Brett Favre', sub: 'GB/NYJ/MIN', val: 71838, badge: 'GB', color: '#203731' }, fact: 'Brees threw for 8,520 more yards than Favre — and retired #2 to Brady.' },
    { id: 'nfl_td_tot', sport: 'nfl', cat: 'NFL CAREER RUSH TD', unit: 'TD', left: { name: 'Emmitt Smith', sub: 'DAL/ARI', val: 164, badge: 'DAL', color: '#041e42' }, right: { name: 'LaDainian Tomlinson', sub: 'SD/NYJ', val: 145, badge: 'LAC', color: '#0080c6' }, fact: 'LT still owns the single-season record with 28 rushing TDs in 2006!' },
    { id: 'nfl_fg', sport: 'nfl', cat: 'NFL LONGEST FG', unit: 'YDS', left: { name: 'Justin Tucker', sub: 'BAL • 2021 vs DET', val: 66, badge: 'BAL', color: '#241773' }, right: { name: 'Matt Prater', sub: 'DEN • 2013 vs TEN', val: 64, badge: 'DEN', color: '#fb4f14' }, fact: 'Tucker’s 66-yarder bounced off the crossbar and fell through as time expired.' },
    { id: 'nfl_rush_szn', sport: 'nfl', cat: 'NFL SINGLE-SZN RUSH', unit: 'YDS', left: { name: 'Eric Dickerson', sub: 'LAR • 1984 Record', val: 2105, badge: 'LAR', color: '#003594' }, right: { name: 'Adrian Peterson', sub: 'MIN • 2012 MVP', val: 2097, badge: 'MIN', color: '#4f2683' }, fact: 'All Day fell just 8 yards short of Dickerson’s all-time rushing record!' },

    // NHL (6)
    { id: 'nhl_gretz', sport: 'nhl', cat: 'NHL CAREER GOALS', unit: 'G', left: { name: 'Wayne Gretzky', sub: 'EDM/LA/NYR', val: 894, badge: 'EDM', color: '#ff4c00' }, right: { name: 'Gordie Howe', sub: 'DET/HFD', val: 801, badge: 'DET', color: '#ce1126' }, fact: 'Gretzky beat Mr. Hockey by 93 goals — and added 1,963 assists!' },
    { id: 'nhl_kane', sport: 'nhl', cat: 'NHL CAREER PTS', unit: 'PTS', left: { name: 'Patrick Kane', sub: 'CHI/DET/NYR', val: 1300, badge: 'CHI', color: '#cf0a2c' }, right: { name: 'Jonathan Toews', sub: 'CHI • Captain Serious', val: 883, badge: 'CHI', color: '#cf0a2c' }, fact: 'Showtime racked up over 400 more regular-season points than Captain Serious.' },
    { id: 'nhl_wins', sport: 'nhl', cat: 'NHL GOALIE WINS', unit: 'WINS', left: { name: 'Martin Brodeur', sub: 'NJ/STL • #1 All-Time', val: 691, badge: 'NJ', color: '#ce1126' }, right: { name: 'Patrick Roy', sub: 'MTL/COL', val: 551, badge: 'COL', color: '#6f263d' }, fact: 'Brodeur leads Roy by 140 career wins — and also won 3 Stanley Cups.' },
    { id: 'nhl_jagr', sport: 'nhl', cat: 'NHL CAREER PTS', unit: 'PTS', left: { name: 'Jaromir Jagr', sub: 'PIT/WSH/NYR', val: 1921, badge: 'PIT', color: '#fcb514' }, right: { name: 'Mark Messier', sub: 'EDM/NYR/VAN', val: 1887, badge: 'NYR', color: '#0038a8' }, fact: 'Jagr played into his mid-40s to edge Messier for #2 all-time in points.' },
    { id: 'nhl_sid_ovi', sport: 'nhl', cat: 'NHL CAREER GOALS', unit: 'G', left: { name: 'Alex Ovechkin', sub: 'WSH • Chasing 894', val: 870, badge: 'WSH', color: '#c8102e' }, right: { name: 'Sidney Crosby', sub: 'PIT • 2005–Present', val: 605, badge: 'PIT', color: '#fcb514' }, fact: 'Ovi is the pure sniper — though Crosby owns a huge edge in career assists.' },
    { id: 'nhl_pim', sport: 'nhl', cat: 'NHL PENALTY MINUTES', unit: 'PIM', left: { name: 'Tiger Williams', sub: 'All-Time #1', val: 3971, badge: 'TOR', color: '#00205b' }, right: { name: 'Bob Probert', sub: 'DET/CHI Legend', val: 3300, badge: 'DET', color: '#ce1126' }, fact: 'Tiger spent over 66 full HOURS sitting in the NHL penalty box!' },

    // TITLES & RINGS (6)
    { id: 'sb_wins', sport: 'records', cat: 'SUPER BOWL TITLES', unit: 'RINGS', left: { name: 'Pittsburgh Steelers', sub: 'Franchise Total', val: 6, badge: 'PIT', color: '#ffb612' }, right: { name: 'Dallas Cowboys', sub: 'Franchise Total', val: 5, badge: 'DAL', color: '#041e42' }, fact: 'Pittsburgh and New England share the NFL record with 6 Lombardi Trophies.' },
    { id: 'nba_rings', sport: 'records', cat: 'NBA CHAMPIONSHIPS', unit: 'TITLES', left: { name: 'Chicago Bulls', sub: 'Franchise Total', val: 6, badge: 'CHI', color: '#ce1141' }, right: { name: 'San Antonio Spurs', sub: 'Franchise Total', val: 5, badge: 'SA', color: '#27251f' }, fact: 'MJ’s two three-peats keep Chicago one ring ahead of the Duncan-era Spurs.' },
    { id: 'nhl_cups', sport: 'records', cat: 'STANLEY CUPS', unit: 'CUPS', left: { name: 'Montreal Canadiens', sub: 'All-Time #1', val: 24, badge: 'MTL', color: '#af1e2d' }, right: { name: 'Toronto Maple Leafs', sub: 'All-Time #2', val: 13, badge: 'TOR', color: '#00205b' }, fact: 'Montreal has nearly DOUBLE Toronto’s Cups — and the Leafs haven’t won since 1967.' },
    { id: 'mlb_ws', sport: 'records', cat: 'WORLD SERIES TITLES', unit: 'TITLES', left: { name: 'New York Yankees', sub: 'Franchise Total', val: 27, badge: 'NYY', color: '#132448' }, right: { name: 'St. Louis Cardinals', sub: 'NL Leader', val: 11, badge: 'STL', color: '#c41e3a' }, fact: 'The Yankees have more World Series titles than the next two teams combined.' },
    { id: 'mlb_chi_ws', sport: 'records', cat: 'WORLD SERIES TITLES', unit: 'TITLES', left: { name: 'Chicago Cubs', sub: '1907, 1908, 2016', val: 3, badge: 'CHC', color: '#0e3386' }, right: { name: 'Chicago White Sox', sub: '1906, 1917, 2005', val: 3, badge: 'CWS', color: '#27251f' }, fact: 'Dead even at 3 apiece! Both sides win this rare tiebreaker!' },
    { id: 'sb_brady_vs', sport: 'records', cat: 'SUPER BOWL RINGS', unit: 'RINGS', left: { name: 'Tom Brady', sub: 'NE (6) + TB (1)', val: 7, badge: 'TB', color: '#d50a0a' }, right: { name: 'Green Bay Packers', sub: 'Super Bowl Era Only', val: 4, badge: 'GB', color: '#203731' }, fact: 'Tom Brady personally owns MORE Super Bowl rings than any single NFL franchise!' },

    // CHICAGO LEGENDS (6)
    { id: 'chi_sacks', sport: 'chicago', cat: 'BEARS SACKS', unit: 'SACKS', left: { name: 'Richard Dent', sub: 'CHI • SB XX MVP', val: 124.5, badge: 'CHI', color: '#c83803' }, right: { name: 'Julius Peppers', sub: 'CHI Only • 2010–2013', val: 37.5, badge: 'CHI', color: '#0b162a' }, fact: 'Dent is the Bears’ all-time sack king — inducted into the Hall of Fame in 2011.' },
    { id: 'chi_hr', sport: 'chicago', cat: 'CUBS CAREER HR', unit: 'HR', left: { name: 'Sammy Sosa', sub: 'Cubs Only', val: 545, badge: 'CHC', color: '#0e3386' }, right: { name: 'Ernie Banks', sub: 'Mr. Cub • 1953–1971', val: 512, badge: 'CHC', color: '#0e3386' }, fact: 'Slammin’ Sammy holds the Cubs franchise record, 33 ahead of Mr. Cub.' },
    { id: 'chi_sox_hr', sport: 'chicago', cat: 'WHITE SOX CAREER HR', unit: 'HR', left: { name: 'Frank Thomas', sub: 'Sox Only', val: 448, badge: 'CWS', color: '#27251f' }, right: { name: 'Paul Konerko', sub: 'Sox Captain', val: 432, badge: 'CWS', color: '#27251f' }, fact: 'Only 16 home runs separate #1 Frank Thomas and #2 Paul Konerko on the South Side.' },
    { id: 'chi_bulls_ast', sport: 'chicago', cat: 'BULLS CAREER AST', unit: 'AST', left: { name: 'Michael Jordan', sub: 'Bulls Only • #1', val: 5012, badge: 'CHI', color: '#ce1141' }, right: { name: 'Scottie Pippen', sub: 'Bulls Only • #2', val: 4494, badge: 'CHI', color: '#ce1141' }, fact: 'MJ is the Bulls’ all-time leader in points, assists, steals, AND rebounds!' },
    { id: 'chi_hawks_g', sport: 'chicago', cat: 'BLACKHAWKS GOALS', unit: 'G', left: { name: 'Bobby Hull', sub: 'The Golden Jet', val: 604, badge: 'CHI', color: '#cf0a2c' }, right: { name: 'Stan Mikita', sub: 'CHI • 22 Seasons', val: 541, badge: 'CHI', color: '#cf0a2c' }, fact: 'Two statues outside the United Center separated by 63 goals.' },
    { id: 'chi_bears_td', sport: 'chicago', cat: 'BEARS PASSING TD', unit: 'TD', left: { name: 'Jay Cutler', sub: 'CHI • 2009–2016', val: 154, badge: 'CHI', color: '#c83803' }, right: { name: 'Sid Luckman', sub: 'CHI • 1939–1950', val: 137, badge: 'CHI', color: '#0b162a' }, fact: 'Cutler still holds the Bears’ career records for passing yards (23,443) and TDs.' },

    // POP & WILD (6)
    { id: 'fun_stadium', sport: 'fun', cat: 'STADIUM CAPACITY', unit: 'SEATS', left: { name: 'Soldier Field', sub: 'Chicago Bears', val: 61500, badge: 'CHI', color: '#c83803' }, right: { name: 'Lambeau Field', sub: 'Green Bay Packers', val: 81441, badge: 'GB', color: '#203731' }, fact: 'Lambeau packs nearly 20,000 more fans into a city of ~107,000 people!' },
    { id: 'fun_ballpark', sport: 'fun', cat: 'BALLPARK CAPACITY', unit: 'SEATS', left: { name: 'Wrigley Field', sub: 'Built 1914', val: 41649, badge: 'CHC', color: '#0e3386' }, right: { name: 'Fenway Park', sub: 'Built 1912', val: 37755, badge: 'BOS', color: '#bd3039' }, fact: 'The Friendly Confines seats about 3,900 more than MLB’s oldest park.' },
    { id: 'fun_height', sport: 'fun', cat: 'PLAYER HEIGHT (IN)', unit: 'IN', left: { name: 'Shaquille O’Neal', sub: '7 ft 1 in', val: 85, badge: 'LAL', color: '#552583' }, right: { name: 'Victor Wembanyama', sub: '7 ft 4 in', val: 88, badge: 'SA', color: '#27251f' }, fact: 'Wemby towers 3 full inches taller than prime Shaq!' },
    { id: 'fun_draft', sport: 'fun', cat: 'DRAFT PICK NUMBER', unit: 'PICK #', left: { name: 'Tom Brady', sub: '2000 NFL Draft', val: 199, badge: 'NE', color: '#002244' }, right: { name: 'Nikola Jokic', sub: '2014 NBA Draft', val: 41, badge: 'DEN', color: '#0e2240' }, fact: 'Brady was drafted during Round 6; Jokic was picked during a Taco Bell ad!' },
    { id: 'fun_beer', sport: 'fun', cat: 'SKYSCRAPER HEIGHT', unit: 'FT', left: { name: 'Willis Tower', sub: 'Chicago • Roof', val: 1451, badge: 'CHI', color: '#1d4ed8' }, right: { name: 'Empire State Bldg', sub: 'NYC • Roof', val: 1250, badge: 'NYC', color: '#334155' }, fact: 'Roof-to-roof, Chicago’s Willis (Sears) Tower beats the Empire State by 201 ft!' },
    { id: 'fun_superbowl', sport: 'fun', cat: 'SUPER BOWL TOTAL PTS', unit: 'PTS', left: { name: 'Highest Scoring SB', sub: 'SB XXIX (SF 49–26 SD)', val: 75, badge: 'SB', color: '#b45309' }, right: { name: 'Lowest Scoring SB', sub: 'SB LIII (NE 13–3 LAR)', val: 16, badge: 'SB', color: '#334155' }, fact: 'A massive 59-point swing between the wildest and stingiest Super Bowls!' }
];

const PICKEM_CATS = [
    { id: 'all', label: 'All Sports' },
    { id: 'nfl', label: 'NFL' },
    { id: 'nba', label: 'NBA' },
    { id: 'mlb', label: 'MLB' },
    { id: 'nhl', label: 'NHL' },
    { id: 'cfb', label: 'College FB' },
    { id: 'cbb', label: 'College Hoops' },
    { id: 'ufc', label: 'UFC / Boxing' },
    { id: 'soccer', label: 'Soccer' },
    { id: 'chicago', label: 'Chicago' },
    { id: 'bar', label: 'Bar Night' }
];
const PICKEM_DECK = [
    // ---- NFL (16) ----
    { id: 'pk1', sport: 'nfl', cat: 'NFL LIVE PROP', q: 'How does the NEXT drive end?', opts: ['Touchdown', 'Field Goal', 'Turnover / Safety', 'Punt'] },
    { id: 'pk2', sport: 'nfl', cat: 'NFL LIVE PROP', q: 'Next play from scrimmage?', opts: ['Run Left / Middle', 'Run Right / Outside', 'Short Pass (≤10 yds)', 'Deep Pass (11+ yds)'] },
    { id: 'pk3', sport: 'nfl', cat: 'NFL RED ZONE', q: 'Which team scores NEXT?', opts: ['Away Team TD', 'Away Team FG', 'Home Team TD', 'Home Team FG'] },
    { id: 'pk4', sport: 'nfl', cat: 'NFL GAME FLOW', q: 'Next penalty called on the field?', opts: ['False Start / Holding', 'Pass Interference', 'Offsides / Unsportsman.', 'No Flag Next 3 Plays'] },
    { id: 'pk5', sport: 'nfl', cat: 'NFL HALFTIME', q: 'First score of the 2nd Half?', opts: ['Passing TD', 'Rushing TD', 'Field Goal', 'Turnover / Def TD'] },
    { id: 'pk25', sport: 'nfl', cat: 'NFL 3RD DOWN', q: 'Result of the NEXT 3rd down?', opts: ['1st Down — Pass', '1st Down — Run', 'Incomplete / Stuffed', 'Sack or Penalty'] },
    { id: 'pk26', sport: 'nfl', cat: 'NFL BIG PLAY', q: 'Next play of 20+ yards?', opts: ['Away Completion', 'Away Run', 'Home Completion', 'Home Run'] },
    { id: 'pk27', sport: 'nfl', cat: 'NFL TURNOVER', q: 'How is the NEXT turnover created?', opts: ['Interception', 'Strip-Sack / Fumble', 'Turnover on Downs', 'Muffed Kick / Punt'] },
    { id: 'pk28', sport: 'nfl', cat: 'NFL KICKING', q: 'Next Field Goal attempt result?', opts: ['Good (Under 40 yds)', 'Good (40–49 yds)', 'Good (50+ yds)', 'Missed / Blocked'] },
    { id: 'pk29', sport: 'nfl', cat: 'NFL 2-MIN DRILL', q: 'Points scored in the final 2 min?', opts: ['0 Points', '3 Points (FG)', '6–8 Points (TD)', '9+ Points (Wild!)'] },
    { id: 'pk30', sport: 'nfl', cat: 'NFL SACK ALERT', q: 'Who gets the NEXT sack?', opts: ['Away Team D-Line', 'Away Team Blitz', 'Home Team D-Line', 'Home Team Blitz'] },
    { id: 'pk31', sport: 'nfl', cat: 'NFL FIRST DOWN', q: 'Yards gained on the next 1st down?', opts: ['Loss / 0 Yards', '1–4 Yards', '5–9 Yards', '10+ Yards (1st Down)'] },
    { id: 'pk32', sport: 'nfl', cat: 'NFL CHALLENGE', q: 'Next replay review / challenge?', opts: ['Catch / No Catch', 'Spot / First Down', 'TD / Goal Line', 'Turnover Confirmed'] },
    { id: 'pk33', sport: 'nfl', cat: 'NFL SPECIAL TMS', q: 'Next kickoff or punt outcome?', opts: ['Touchback / Fair Catch', 'Return 1–19 Yards', 'Return 20+ Yards', 'Flag / Muff / Block'] },
    { id: 'pk34', sport: 'nfl', cat: 'NFL QB CALL', q: 'Next pass target on the field?', opts: ['Wide Receiver', 'Tight End', 'RB Checkdown', 'Throwaway / Scramble'] },
    { id: 'pk35', sport: 'nfl', cat: 'NFL QUARTER', q: 'Who wins THIS quarter?', opts: ['Away by 7+', 'Away by 1–6', 'Home by 1–6', 'Home by 7+'] },

    // ---- NBA (14) ----
    { id: 'pk6', sport: 'nba', cat: 'NBA LIVE PROP', q: 'How is the NEXT basket scored?', opts: ['3-Pointer', 'Layup / Dunk', 'Mid-Range Jumper', 'Free Throw'] },
    { id: 'pk7', sport: 'nba', cat: 'NBA MOMENTUM', q: 'Next whistle on the court?', opts: ['Shooting Foul', 'Turnover / Travel', 'Out of Bounds', 'Timeout Called'] },
    { id: 'pk8', sport: 'nba', cat: 'NBA CRUNCH TIME', q: 'Who hits the next 3-pointer?', opts: ['Away Starter', 'Away Bench', 'Home Starter', 'Home Bench'] },
    { id: 'pk9', sport: 'nba', cat: 'NBA QUARTER PROP', q: 'Final margin of THIS quarter?', opts: ['Away by 5+', 'Away by 1–4', 'Home by 1–4', 'Home by 5+'] },
    { id: 'pk36', sport: 'nba', cat: 'NBA BIG MOMENT', q: 'Next highlight play on the floor?', opts: ['Poster Dunk', 'Logo / Stepback 3', 'Chase-Down Block', 'Alley-Oop / Steal'] },
    { id: 'pk37', sport: 'nba', cat: 'NBA FREE THROWS', q: 'Result of the next 2-shot trip?', opts: ['Makes Both (2/2)', 'Makes 1st Only', 'Makes 2nd Only', 'Bricks Both (0/2)'] },
    { id: 'pk38', sport: 'nba', cat: 'NBA TIMEOUT', q: 'Who calls the NEXT timeout?', opts: ['Away Coach', 'Home Coach', 'TV / Media Timeout', 'No TO Next 2 Min'] },
    { id: 'pk39', sport: 'nba', cat: 'NBA RUN ALERT', q: 'First team to score 6 unanswered?', opts: ['Away Team Run', 'Home Team Run', 'Trades Baskets', 'Scoreless Drought'] },
    { id: 'pk40', sport: 'nba', cat: 'NBA REBOUND', q: 'Next missed FG rebound?', opts: ['Away Defensive', 'Away Offensive', 'Home Defensive', 'Home Offensive'] },
    { id: 'pk41', sport: 'nba', cat: 'NBA BUZZER', q: 'Last shot of THIS quarter?', opts: ['Made 2-Pointer', 'Made 3-Pointer', 'Free Throws / Foul', 'Miss / Blocked'] },
    { id: 'pk42', sport: 'nba', cat: 'NBA FOUL TROUBLE', q: 'Next personal foul called?', opts: ['Away Guard/Wing', 'Away Big Man', 'Home Guard/Wing', 'Home Big Man'] },
    { id: 'pk43', sport: 'nba', cat: 'NBA TURNOVER', q: 'Type of the NEXT turnover?', opts: ['Steal (Live Ball)', 'Bad Pass Out of Bounds', 'Travel / Charge', 'Shot Clock Violation'] },
    { id: 'pk44', sport: 'nba', cat: 'NBA REVIEW', q: 'Next Coach Challenge / Review?', opts: ['Call Overturned', 'Call Stands', 'Clear Path / Flagrant', 'Out of Bounds Flip'] },
    { id: 'pk45', sport: 'nba', cat: 'NBA HALF TOTAL', q: 'Points scored next 2 minutes?', opts: ['0–4 Points', '5–7 Points', '8–10 Points', '11+ Points (Track Meet)'] },

    // ---- MLB (14) ----
    { id: 'pk10', sport: 'mlb', cat: 'MLB AT-BAT PROP', q: 'Result of the NEXT plate appearance?', opts: ['Strikeout', 'Base Hit', 'Walk / HBP', 'Out in Play'] },
    { id: 'pk11', sport: 'mlb', cat: 'MLB PITCH CALL', q: 'First pitch of the next batter?', opts: ['Fastball — Strike', 'Fastball — Ball', 'Off-Speed — Strike', 'Ball Put in Play'] },
    { id: 'pk12', sport: 'mlb', cat: 'MLB INNING PROP', q: 'Runs scored in THIS half-inning?', opts: ['0 Runs (Scoreless)', '1 Run', '2 Runs', '3+ Runs (Big Inning)'] },
    { id: 'pk13', sport: 'mlb', cat: 'MLB BIG MOMENT', q: 'Next extra-base hit?', opts: ['Double (2B)', 'Triple (3B)', 'Solo Home Run', '2+ Run Home Run'] },
    { id: 'pk46', sport: 'mlb', cat: 'MLB STRIKEOUT', q: 'How is the NEXT strikeout recorded?', opts: ['Swinging — Fastball', 'Swinging — Breaking', 'Looking (Caught K)', 'Foul Tip / Dropped 3rd'] },
    { id: 'pk47', sport: 'mlb', cat: 'MLB BASERUNNING', q: 'What happens with the next runner?', opts: ['Stolen Base', 'Caught Stealing', 'Wild Pitch / Error', 'Double Play'] },
    { id: 'pk48', sport: 'mlb', cat: 'MLB COUNT CALL', q: 'How many pitches in THIS at-bat?', opts: ['1–2 Pitches', '3–4 Pitches', '5–6 Pitches', '7+ Pitches (Battle)'] },
    { id: 'pk49', sport: 'mlb', cat: 'MLB HIT LOCATION', q: 'Where is the next ball in play hit?', opts: ['Pull Side (Infield)', 'Up the Middle', 'Opposite Field', 'Outfield Fly / Line'] },
    { id: 'pk50', sport: 'mlb', cat: 'MLB BULLPEN', q: 'Next mound interruption?', opts: ['Pitching Change', 'Catcher Visit', 'Coach Mound Visit', 'Pitch Clock Violation'] },
    { id: 'pk51', sport: 'mlb', cat: 'MLB DEFENSE', q: 'Next out recorded?', opts: ['Strikeout (K)', 'Groundout', 'Flyout / Popout', 'Lineout / Tag Out'] },
    { id: 'pk52', sport: 'mlb', cat: 'MLB SCORING', q: 'How does the NEXT run score?', opts: ['Single / Double', 'Home Run', 'Sac Fly / Groundout', 'Walk / WP / Error'] },
    { id: 'pk53', sport: 'mlb', cat: 'MLB REPLAY', q: 'Next challenge on the bases?', opts: ['Safe at 1st/2nd', 'Out at 1st/2nd', 'Home Plate Play', 'Fair / Foul Review'] },
    { id: 'pk54', sport: 'mlb', cat: 'MLB CLEAN INNING', q: 'Next 3 batters faced?', opts: ['1-2-3 Clean', '1 Baserunner', '2 Baserunners', '3+ (Traffic!)'] },
    { id: 'pk55', sport: 'mlb', cat: 'MLB LEAD CHANGE', q: 'Next scoring team?', opts: ['Away — 1 Run', 'Away — 2+ Runs', 'Home — 1 Run', 'Home — 2+ Runs'] },

    // ---- NHL (12) ----
    { id: 'pk14', sport: 'nhl', cat: 'NHL LIVE PROP', q: 'What happens FIRST in this period?', opts: ['Power Play / Penalty', 'Goal Scored', 'Icing Call', 'Big Hit / Fight'] },
    { id: 'pk15', sport: 'nhl', cat: 'NHL GOAL CALL', q: 'How is the NEXT goal scored?', opts: ['Even Strength', 'Power Play Goal', 'Tip-In / Rebound', 'Breakaway / EN'] },
    { id: 'pk16', sport: 'nhl', cat: 'NHL PERIOD PROP', q: 'Shots on goal next 5 minutes?', opts: ['0–2 Shots', '3–4 Shots', '5–6 Shots', '7+ Shots'] },
    { id: 'pk56', sport: 'nhl', cat: 'NHL POWER PLAY', q: 'Next penalty called on the ice?', opts: ['Tripping / Hooking', 'Slashing / High-Stick', 'Roughing / Boarding', 'Too Many Men / Delay'] },
    { id: 'pk57', sport: 'nhl', cat: 'NHL GOALIE WATCH', q: 'Next big save made?', opts: ['Glove Snag', 'Pad Kick Save', 'Blocker Deflection', 'Post / Crossbar!'] },
    { id: 'pk58', sport: 'nhl', cat: 'NHL FACEOFF', q: 'Next faceoff win?', opts: ['Away — Clean Win', 'Home — Clean Win', 'Scramble / Tied Up', 'Ref Drops / Violation'] },
    { id: 'pk59', sport: 'nhl', cat: 'NHL SHOT TYPE', q: 'Next shot on goal?', opts: ['Wrist / Snap Shot', 'Slap Shot from Point', 'Backhand / Wrap', 'Tip / Deflection'] },
    { id: 'pk60', sport: 'nhl', cat: 'NHL NEXT WHISTLE', q: 'What stops the clock NEXT?', opts: ['Goalie Cover / Freeze', 'Icing', 'Offside', 'Penalty / Goal'] },
    { id: 'pk61', sport: 'nhl', cat: 'NHL PHYSICAL', q: 'First team to land a big hit / scrum?', opts: ['Away Forward', 'Away Defenseman', 'Home Forward', 'Home Defenseman'] },
    { id: 'pk62', sport: 'nhl', cat: 'NHL PERIOD SCORE', q: 'Total goals in THIS period?', opts: ['0 Goals', '1 Goal', '2 Goals', '3+ Goals (Lamp Lit!)'] },
    { id: 'pk63', sport: 'nhl', cat: 'NHL EMPTY NET', q: 'Late-game goalie pull outcome?', opts: ['Empty-Net Goal', 'Tying Goal Scored!', 'Icing / Timeout', 'Clock Runs Out'] },
    { id: 'pk64', sport: 'nhl', cat: 'NHL NEXT SCORE', q: 'Which team lights the lamp NEXT?', opts: ['Away Team Forward', 'Away Team D-Man', 'Home Team Forward', 'Home Team D-Man'] },

    // ---- COLLEGE FOOTBALL (8) ----
    { id: 'pk65', sport: 'cfb', cat: 'CFB 4TH DOWN', q: 'Next 4th-down decision?', opts: ['Go For It — Convert', 'Go For It — Stuffed', 'Field Goal Attempt', 'Punt It Away'] },
    { id: 'pk66', sport: 'cfb', cat: 'CFB LIVE PROP', q: 'How does the NEXT drive end?', opts: ['Big-Play TD (25+ yds)', 'Short TD (Inside 25)', 'Field Goal', 'Punt / Turnover'] },
    { id: 'pk67', sport: 'cfb', cat: 'CFB CHAOS', q: 'Next wild college play?', opts: ['QB Scramble 15+ Yds', 'Trick / Gadget Play', 'Pick / Fumble', 'Blocked Kick'] },
    { id: 'pk68', sport: 'cfb', cat: 'CFB RIVALRY', q: 'Next penalty flag?', opts: ['False Start (Crowd!)', 'Holding / Illegal', 'Pass Interference', 'Targeting / Personal'] },
    { id: 'pk69', sport: 'cfb', cat: 'CFB RED ZONE', q: 'Red zone trip outcome?', opts: ['Passing TD', 'Rushing TD', 'Field Goal', 'Turnover / Miss'] },
    { id: 'pk70', sport: 'cfb', cat: 'CFB 2-PT CALL', q: 'Next PAT / 2-Point decision?', opts: ['Extra Point Good', 'Go For 2 — Good', 'Go For 2 — Failed', 'Miss / Block'] },
    { id: 'pk71', sport: 'cfb', cat: 'CFB MOMENTUM', q: 'Next team to score?', opts: ['Away TD', 'Away FG', 'Home TD', 'Home FG'] },
    { id: 'pk72', sport: 'cfb', cat: 'CFB BROADCAST', q: 'First sideline cutaway next break?', opts: ['Student Section', 'Marching Band', 'Head Coach Yelling', 'Mascot Cam'] },

    // ---- COLLEGE HOOPS (8) ----
    { id: 'pk73', sport: 'cbb', cat: 'CBB LIVE PROP', q: 'How is the NEXT bucket scored?', opts: ['3-Pointer', 'Paint / Layup', 'Mid-Range Shot', 'Free Throw'] },
    { id: 'pk74', sport: 'cbb', cat: 'CBB MADNESS', q: 'First team to go on a 5–0 run?', opts: ['Away Team', 'Home Team', 'Deadlocked', 'Free Throw Trade'] },
    { id: 'pk75', sport: 'cbb', cat: 'CBB PRESS BREAK', q: 'Next turnover in the backcourt?', opts: ['Steal / Breakaway', '10-Second / Travel', 'Bad Pass Out', 'Foul on Press'] },
    { id: 'pk76', sport: 'cbb', cat: 'CBB FOUL LINE', q: 'Next 1-and-1 bonus trip?', opts: ['Makes Both (2/2)', 'Makes Front End Only', 'Bricks Front End (0)', 'Lane Violation / Off Reb'] },
    { id: 'pk77', sport: 'cbb', cat: 'CBB NEXT STOP', q: 'What stops play NEXT?', opts: ['Shooting Foul', 'Turnover', 'Under-4/8/12 Media TO', 'Team Timeout'] },
    { id: 'pk78', sport: 'cbb', cat: 'CBB CRUNCH TIME', q: 'Game margin at next media timeout?', opts: ['Away by 6+', 'Away by 1–5', 'Home by 1–5', 'Home by 6+'] },
    { id: 'pk79', sport: 'cbb', cat: 'CBB UPSET WATCH', q: 'Who hits the next clutch 3?', opts: ['Away Guard', 'Away Wing / Big', 'Home Guard', 'Home Wing / Big'] },
    { id: 'pk80', sport: 'cbb', cat: 'CBB REBOUND', q: 'Result after next missed 3-pointer?', opts: ['Defense Rebound', 'Off Reb + Putback', 'Off Reb + Kickout', 'Tipped Out of Bounds'] },

    // ---- UFC / BOXING (8) ----
    { id: 'pk81', sport: 'ufc', cat: 'FIGHT NIGHT', q: 'How does THIS fight end?', opts: ['KO / TKO', 'Submission', 'Unanimous Decision', 'Split / Draw'] },
    { id: 'pk82', sport: 'ufc', cat: 'FIGHT ROUND', q: 'Which round does it finish?', opts: ['Round 1–2', 'Round 3', 'Championship Rd (4–5)', 'Goes the Distance'] },
    { id: 'pk83', sport: 'ufc', cat: 'COMBAT PROP', q: 'First major moment THIS round?', opts: ['Knockdown / Stagger', 'Takedown Landed', 'Big Body / Leg Kick', 'Clinch / Cage Control'] },
    { id: 'pk84', sport: 'ufc', cat: 'OCTAGON CALL', q: 'Will a fighter get taken down this rd?', opts: ['Red / Home Fighter', 'Blue / Away Fighter', 'Both Score TDs', 'All Stand-Up!'] },
    { id: 'pk85', sport: 'ufc', cat: 'FIGHT STOP', q: 'First referee interruption?', opts: ['Low Blow / Eye Poke', 'Fence Grab Warning', 'Cut / Doctor Check', 'No Pause This Round'] },
    { id: 'pk86', sport: 'ufc', cat: 'STRIKING', q: 'Who lands the harder shot first?', opts: ['Away — Head Shot', 'Away — Body / Leg', 'Home — Head Shot', 'Home — Body / Leg'] },
    { id: 'pk87', sport: 'ufc', cat: 'SCORECARD', q: 'Who wins THIS round on cards?', opts: ['Away Clear (10–9)', 'Home Clear (10–9)', '10–8 Dominant Round', 'Too Close to Call'] },
    { id: 'pk88', sport: 'ufc', cat: 'CORNER CAM', q: 'What happens between rounds?', opts: ['Ice / Cutman Work', 'Coach Fires Fighter Up', 'Water Spill / Slow Replay', 'Both Fighters Standing'] },

    // ---- SOCCER / MLS (8) ----
    { id: 'pk89', sport: 'soccer', cat: 'SOCCER LIVE', q: 'How is the NEXT goal scored?', opts: ['Open Play — Foot', 'Header / Set Piece', 'Penalty / Free Kick', 'Own Goal / Long Shot'] },
    { id: 'pk90', sport: 'soccer', cat: 'SOCCER EVENT', q: 'What happens FIRST in the next 5 min?', opts: ['Corner Kick', 'Shot on Target', 'Yellow Card', 'Throw-In / Foul Run'] },
    { id: 'pk91', sport: 'soccer', cat: 'CARD WATCH', q: 'Next card shown by the ref?', opts: ['Away Yellow Card', 'Home Yellow Card', 'Red Card (Sent Off!)', 'No Card Next 10 Min'] },
    { id: 'pk92', sport: 'soccer', cat: 'SET PIECE', q: 'Outcome of the NEXT corner kick?', opts: ['Header / Shot on Goal', 'Keeper Punches/Claims', 'Cleared Out of Box', 'Penalty / Short Corner'] },
    { id: 'pk93', sport: 'soccer', cat: 'VAR CHECK', q: 'Next big stoppage / VAR call?', opts: ['Offside Check', 'Penalty Check', 'Foul / Goal Review', 'Injury / Time Waste'] },
    { id: 'pk94', sport: 'soccer', cat: 'STOPPAGE TIME', q: 'How much added time announced?', opts: ['1–2 Minutes', '3–4 Minutes', '5–6 Minutes', '7+ Minutes!'] },
    { id: 'pk95', sport: 'soccer', cat: 'KEEPER CALL', q: 'Next big save by goalkeeper?', opts: ['Diving Stop', 'Foot / Reaction Save', 'Punch Over Bar', 'Hits Post / Wide'] },
    { id: 'pk96', sport: 'soccer', cat: 'NEXT SCORE', q: 'Next team to hit the back of the net?', opts: ['Away Team', 'Home Team', 'Woodwork First', 'Scoreless Next 15 Min'] },

    // ---- CHICAGO (8) ----
    { id: 'pk17', sport: 'chicago', cat: 'CHICAGO SPORTS', q: 'Next Chicago team to win their next game?', opts: ['Bears', 'Bulls', 'Blackhawks', 'Cubs / White Sox'] },
    { id: 'pk18', sport: 'chicago', cat: 'BEARS PROP', q: 'How do the Bears score their NEXT TD?', opts: ['Pass Under 20 Yds', 'Pass 20+ Yards', 'Rushing TD', 'Defense / Special Tms'] },
    { id: 'pk19', sport: 'chicago', cat: 'WRIGLEY / SOUTH SIDE', q: 'Which Chicago game hits a 7+ run inning first?', opts: ['Cubs Home Game', 'Cubs Road Game', 'White Sox Home', 'White Sox Road'] },
    { id: 'pk20', sport: 'chicago', cat: 'MADHOUSE PROP', q: 'Who leads Chicago in scoring next game?', opts: ['Starting Guard', 'Starting Forward', 'Center / Post', 'Bench Microwave'] },
    { id: 'pk97', sport: 'chicago', cat: 'SOLDIER FIELD', q: 'Bears drive inside opponent 30?', opts: ['Touchdown!', 'Field Goal', 'Turnover / Sack Out', '4th-Down Stop'] },
    { id: 'pk98', sport: 'chicago', cat: 'UNITED CENTER', q: 'Next Blackhawks goal scorer?', opts: ['Top-Line Center', 'Winger', 'Defenseman Point Shot', 'Power-Play Unit'] },
    { id: 'pk99', sport: 'chicago', cat: 'WINDY CITY', q: 'Next Cubs / Sox highlight play?', opts: ['Home Run!', 'Stolen Base', 'Double Play', 'Diving Catch'] },
    { id: 'pk100', sport: 'chicago', cat: 'CHITOWN PRIDE', q: 'Best bar chant tonight?', opts: ['BEAR DOWN!', 'GO CUBS GO!', 'CHELSEA DAGGER!', 'SEE RED!'] },

    // ---- BAR NIGHT (8) ----
    { id: 'pk21', sport: 'bar', cat: 'BAR NIGHT PROP', q: 'Next song played on the Jukebox?', opts: ['Classic Rock', '90s / 2000s Hit', 'Country Anthem', 'Hip-Hop / Party'] },
    { id: 'pk22', sport: 'bar', cat: 'BAR CROWD CALL', q: 'What do TV cameras show during the next break?', opts: ['Head Coach Reaction', 'Fan Sign / Crowd', 'Slow-Mo Replay', 'Beer / Truck Ad'] },
    { id: 'pk23', sport: 'bar', cat: 'GAME NIGHT PROP', q: 'First announcer cliché in the next 5 min?', opts: ['“Momentum”', '“Physicality”', '“Red Zone / Clutch”', '“What a Play!”'] },
    { id: 'pk24', sport: 'bar', cat: 'FINAL BUZZER', q: 'Who takes tonight’s final bar tab brag?', opts: ['Table 1–4', 'Bar Rail Crew', 'Patio Squad', 'Bartender Pick'] },
    { id: 'pk101', sport: 'bar', cat: 'COMMERCIAL BREAK', q: 'First TV commercial up next?', opts: ['Beer / Seltzer Ad', 'Sportsbook / Betting', 'Car / Truck Ad', 'Fast Food / Pizza'] },
    { id: 'pk102', sport: 'bar', cat: 'NEXT DRINK ORDER', q: 'Next order at the bar rail?', opts: ['Domestic Draft / Can', 'Craft Beer / IPA', 'Shot / Mixed Drink', 'Wings / Appetizer'] },
    { id: 'pk103', sport: 'bar', cat: 'BAR REACTION', q: 'Loudest bar moment next 5 min?', opts: ['Big Score Cheer', 'Ref Boo!', 'Close Miss Gasp', 'Song Singalong'] },
    { id: 'pk104', sport: 'bar', cat: 'STADIUM CAM', q: 'First stat graphic flashed on screen?', opts: ['Player Season Avg', 'Team Streak / Record', 'Win Probability', 'Injury / Weather Note'] }
];

const OU_CATS = [
    { id: 'all', label: 'All Sports' },
    { id: 'nfl', label: 'NFL' },
    { id: 'nba', label: 'NBA' },
    { id: 'mlb', label: 'MLB' },
    { id: 'nhl', label: 'NHL' },
    { id: 'cfb', label: 'College FB' },
    { id: 'chicago', label: 'Chicago' },
    { id: 'bar', label: 'Bar Night' }
];
const OU_DECK = [
    // NFL (8)
    { id: 'ou1', sport: 'nfl', cat: 'NFL PASSING', label: 'QB Passing Yards', line: 249.5, note: 'Starting QB • Full game' },
    { id: 'ou2', sport: 'nfl', cat: 'NFL GAME TOTAL', label: 'Combined Points Scored', line: 44.5, note: 'Both teams combined' },
    { id: 'ou9', sport: 'nfl', cat: 'NFL RUSHING', label: 'Team Rushing Yards', line: 114.5, note: 'Offense total rush yds' },
    { id: 'ou10', sport: 'nfl', cat: 'NFL PASSING', label: 'Longest Completion (Yds)', line: 34.5, note: 'Either team • Air + YAC' },
    { id: 'ou11', sport: 'nfl', cat: 'NFL DEFENSE', label: 'Combined Sacks', line: 4.5, note: 'Both defenses combined' },
    { id: 'ou12', sport: 'nfl', cat: 'NFL TURNOVERS', label: 'Total Turnovers', line: 2.5, note: 'INTs + fumbles lost' },
    { id: 'ou13', sport: 'nfl', cat: 'NFL KICKING', label: 'Total Field Goals Made', line: 3.5, note: 'Both kickers combined' },
    { id: 'ou14', sport: 'nfl', cat: 'NFL FLAGS', label: 'Combined Penalties Called', line: 11.5, note: 'Accepted penalties only' },
    // NBA (6)
    { id: 'ou3', sport: 'nba', cat: 'NBA SCORING', label: 'Leading Scorer Points', line: 27.5, note: 'Includes overtime' },
    { id: 'ou4', sport: 'nba', cat: 'NBA GAME TOTAL', label: 'Combined Total Points', line: 221.5, note: 'Both teams • Full game' },
    { id: 'ou8', sport: 'nba', cat: 'NBA SHOOTING', label: 'Total Made 3-Pointers', line: 24.5, note: 'Both teams combined' },
    { id: 'ou15', sport: 'nba', cat: 'NBA PLAYMAKING', label: 'Leading Guard Assists', line: 7.5, note: 'Official box score' },
    { id: 'ou16', sport: 'nba', cat: 'NBA GLASS', label: 'Total Game Rebounds', line: 88.5, note: 'Both teams combined' },
    { id: 'ou17', sport: 'nba', cat: 'NBA QUARTER', label: 'Highest-Scoring Quarter', line: 61.5, note: 'Single quarter combined' },
    // MLB (6)
    { id: 'ou6', sport: 'mlb', cat: 'MLB STRIKEOUTS', label: 'Starting Pitcher Ks', line: 6.5, note: 'Starter only' },
    { id: 'ou18', sport: 'mlb', cat: 'MLB TOTAL RUNS', label: 'Combined Total Runs', line: 8.5, note: 'Full game incl. extras' },
    { id: 'ou19', sport: 'mlb', cat: 'MLB POWER', label: 'Total Home Runs Hit', line: 2.5, note: 'Both teams combined' },
    { id: 'ou20', sport: 'mlb', cat: 'MLB HITS', label: 'Combined Team Hits', line: 16.5, note: 'Both lineups combined' },
    { id: 'ou21', sport: 'mlb', cat: 'MLB FIRST INNING', label: 'Runs in 1st Inning (NRFI)', line: 0.5, note: 'Over = YRFI • Under = NRFI' },
    { id: 'ou22', sport: 'mlb', cat: 'MLB PITCHING', label: 'Total Pitches Thrown (1st 5)', line: 159.5, note: 'Both teams combined' },
    // NHL (6)
    { id: 'ou5', sport: 'nhl', cat: 'NHL TOTAL GOALS', label: 'Total Goals Scored', line: 5.5, note: 'Regulation + OT' },
    { id: 'ou23', sport: 'nhl', cat: 'NHL SHOTS', label: 'Combined Shots on Goal', line: 58.5, note: 'Both teams combined' },
    { id: 'ou24', sport: 'nhl', cat: 'NHL SPECIAL TMS', label: 'Total Power-Play Goals', line: 1.5, note: 'Both teams combined' },
    { id: 'ou25', sport: 'nhl', cat: 'NHL PHYSICAL', label: 'Combined Penalty Minutes', line: 14.5, note: 'PIM • Both teams' },
    { id: 'ou26', sport: 'nhl', cat: 'NHL PERIOD', label: 'Goals in THIS Period', line: 1.5, note: 'Current period only' },
    { id: 'ou27', sport: 'nhl', cat: 'NHL GOALIE', label: 'Combined Goalie Saves', line: 52.5, note: 'Both nets combined' },
    // College FB (4)
    { id: 'ou28', sport: 'cfb', cat: 'CFB SHOOTOUT', label: 'Combined Total Points', line: 54.5, note: 'Both teams combined' },
    { id: 'ou29', sport: 'cfb', cat: 'CFB BIG PLAY', label: 'Longest TD of the Game (Yds)', line: 44.5, note: 'Either team • Rush/Pass' },
    { id: 'ou30', sport: 'cfb', cat: 'CFB 4TH DOWN', label: 'Combined 4th-Down Tries', line: 3.5, note: 'Going for it only' },
    { id: 'ou31', sport: 'cfb', cat: 'CFB RUSHING', label: 'Total Rushing TDs', line: 3.5, note: 'Both teams combined' },
    // Chicago (5)
    { id: 'ou7', sport: 'chicago', cat: 'BEARS CLASSIC', label: 'Bears TD Passes Today', line: 1.5, note: 'Passing TDs only' },
    { id: 'ou32', sport: 'chicago', cat: 'BULLS CLASSIC', label: 'Bulls Made 3-Pointers', line: 12.5, note: 'Chicago team total' },
    { id: 'ou33', sport: 'chicago', cat: 'HAWKS CLASSIC', label: 'Blackhawks Shots on Goal', line: 28.5, note: 'Regulation + OT' },
    { id: 'ou34', sport: 'chicago', cat: 'WRIGLEY / SOX', label: 'Chicago Team Runs Today', line: 4.5, note: 'Cubs or White Sox' },
    { id: 'ou35', sport: 'chicago', cat: 'CHI PRIMETIME', label: 'Chicago Margin of Victory', line: 3.5, note: 'Over = win by 4+' },
    // Bar Night (5)
    { id: 'ou36', sport: 'bar', cat: 'BAR NIGHT', label: 'Commercials This Break', line: 6.5, note: 'Count full ads until kickoff/play' },
    { id: 'ou37', sport: 'bar', cat: 'BAR RAIL', label: 'Drinks Ordered Next 5 Min', line: 9.5, note: 'Bartender honors count!' },
    { id: 'ou38', sport: 'bar', cat: 'BROADCAST', label: 'Times Ref Shown on Replay', line: 2.5, note: 'Next 10 min of clock' },
    { id: 'ou39', sport: 'bar', cat: 'HALF-HOUR', label: 'Total Cheers / Boos Next 5m', line: 4.5, note: 'Whole bar room noise' },
    { id: 'ou40', sport: 'bar', cat: 'POSTGAME', label: 'Seconds Until Next Score', line: 119.5, note: 'Game clock under 2:00!' }
];

const SURVIVOR_MATCHUPS = [
    { id: 'sv1', league: 'NFL', away: 'CHI', home: 'GB' },
    { id: 'sv2', league: 'NFL', away: 'KC', home: 'BUF' },
    { id: 'sv3', league: 'NFL', away: 'DET', home: 'MIN' },
    { id: 'sv4', league: 'NFL', away: 'PHI', home: 'DAL' },
    { id: 'sv5', league: 'NBA', away: 'CHI', home: 'MIL' },
    { id: 'sv6', league: 'NHL', away: 'CHI', home: 'STL' }
];

const TUNE_GENRES = [
    { id: 'all', label: 'All Genres (Mix)' },
    { id: 'rock', label: 'Classic Rock' },
    { id: '80s90s', label: '80s & 90s' },
    { id: 'pop', label: 'Pop / 2000s' },
    { id: 'country', label: 'Country' },
    { id: 'hiphop', label: 'Hip-Hop / R&B' },
    { id: 'bar', label: 'Bar Singalongs' },
    { id: 'sports', label: 'Sports Anthems' },
    { id: 'holiday', label: 'Holiday' }
];
const TUNE_DECK = [
    // Classic Rock
    { id: 'rk1', genre: 'rock', cat: 'CLASSIC ROCK', query: "Don't Stop Believin' Journey", title: "Don't Stop Believin'", artist: 'Journey', clue: '1981 arena power ballad • "Just a small-town girl..."', fact: 'Despite mentioning "South Detroit," there is no South Detroit — Steve Perry just loved the rhythm of the phrase.', decoys: ['Faithfully', 'Separate Ways', 'Any Way You Want It'], notes: [330,370,415,494,415,370,330,370], tempo: 118 },
    { id: 'rk2', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Bohemian Rhapsody Queen', title: 'Bohemian Rhapsody', artist: 'Queen', clue: '1975 six-minute operatic rock epic', fact: 'Queen layered roughly 180 vocal overdubs for the operatic section on a 24-track tape.', decoys: ['Somebody to Love', 'Under Pressure', 'Killer Queen'], notes: [392,440,466,523,466,440,392,349], tempo: 110 },
    { id: 'rk3', genre: 'rock', cat: 'CLASSIC ROCK', query: "Livin' on a Prayer Bon Jovi", title: "Livin' on a Prayer", artist: 'Bon Jovi', clue: '1986 talk-box anthem about Tommy & Gina', fact: 'Jon Bon Jovi almost left this song off Slippery When Wet until Richie Sambora pushed to rework it with the talk box.', decoys: ['You Give Love a Bad Name', 'Wanted Dead or Alive', 'It’s My Life'], notes: [330,330,330,392,440,392,330,294], tempo: 122 },
    { id: 'rk4', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Sweet Home Alabama Lynyrd Skynyrd', title: 'Sweet Home Alabama', artist: 'Lynyrd Skynyrd', clue: '1974 Southern rock guitar riff classic', fact: 'Written partly as a playful musical reply to Neil Young’s songs "Southern Man" and "Alabama."', decoys: ['Free Bird', 'Simple Man', 'Gimme Three Steps'], notes: [294,294,262,262,196,196,247,294], tempo: 108 },
    { id: 'rk5', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Back in Black AC/DC', title: 'Back in Black', artist: 'AC/DC', clue: '1980 crunchy hard-rock chord anthem', fact: 'Recorded as a tribute to original frontman Bon Scott — it became one of the best-selling albums in history.', decoys: ['Highway to Hell', 'You Shook Me All Night Long', 'T.N.T.'], notes: [330,294,220,247,262,294,330,220], tempo: 96 },
    { id: 'rk6', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Hotel California Eagles', title: 'Hotel California', artist: 'Eagles', clue: '1977 iconic twin-guitar desert classic', fact: 'Don Felder sent a rough instrumental demo originally titled "Mexican Reggae" before the band transformed it.', decoys: ['Take It Easy', 'Desperado', 'Life in the Fast Lane'], notes: [247,294,370,494,370,294,330,370], tempo: 90 },
    { id: 'rk7', genre: 'rock', cat: 'CLASSIC ROCK', query: "Sweet Child O' Mine Guns N' Roses", title: "Sweet Child O' Mine", artist: "Guns N' Roses", clue: '1987 unforgettable soaring guitar-intro ballad', fact: 'Slash initially invented the iconic opening riff as a goofy string-skipping warm-up exercise.', decoys: ['Paradise City', 'Welcome to the Jungle', 'November Rain'], notes: [294,587,440,392,784,440,740,440], tempo: 125 },
    { id: 'rk8', genre: 'rock', cat: 'CLASSIC ROCK', query: 'More Than a Feeling Boston', title: 'More Than a Feeling', artist: 'Boston', clue: '1976 polished arena-rock debut classic', fact: 'Tom Scholz recorded most of Boston’s debut album in his Massachusetts basement using gear he built himself.', decoys: ['Peace of Mind', 'Carry On Wayward Son', 'Dream On'], notes: [294,370,440,392,330,294,294,330], tempo: 109 },
    { id: 'rk9', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Carry On Wayward Son Kansas', title: 'Carry On Wayward Son', artist: 'Kansas', clue: '1976 harmonized rock radio staple', fact: 'Written by Kerry Livgren as a last-minute addition the day before recording ended — it became Kansas’ biggest hit.', decoys: ['Dust in the Wind', 'Renegade', 'Wheel in the Sky'], notes: [262,294,330,392,330,294,220,262], tempo: 126 },
    { id: 'rk10', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Fortunate Son Creedence Clearwater Revival', title: 'Fortunate Son', artist: 'Creedence Clearwater Revival', clue: '1969 punchy two-minute protest rocker', fact: 'John Fogerty wrote the lyrics in roughly 20 minutes and it stays one of the most iconic classic-rock tracks ever.', decoys: ['Bad Moon Rising', 'Have You Ever Seen the Rain', 'Proud Mary'], notes: [392,349,262,220,392,349,262,294], tempo: 133 },
    { id: 'rk11', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Free Fallin Tom Petty', title: 'Free Fallin’', artist: 'Tom Petty', clue: '1989 sun-drenched California highway classic', fact: 'Written and recorded in a single session with Jeff Lynne while Tom Petty was improvising chords on a keyboard.', decoys: ['American Girl', 'I Won’t Back Down', 'Learning to Fly'], notes: [349,392,392,349,262,349,392,349], tempo: 84 },
    { id: 'rk12', genre: 'rock', cat: 'CLASSIC ROCK', query: 'Come Together The Beatles', title: 'Come Together', artist: 'The Beatles', clue: '1969 swampy bass-groove Abbey Road opener', fact: 'The whispery "shoot me" sound at the start is John Lennon saying "shoot me" with a sharp hand clap layered over it.', decoys: ['Hey Jude', 'Let It Be', 'Here Comes the Sun'], notes: [294,294,349,294,262,294,220,262], tempo: 82 },
    // 80s & 90s Throwbacks
    { id: 'er1', genre: '80s90s', cat: '80S CLASSIC', query: 'Africa Toto', title: 'Africa', artist: 'Toto', clue: '1982 synth-and-percussion singalong', fact: 'Co-writer David Paich had never visited Africa when he wrote the lyrics in his living room.', decoys: ['Rosanna', 'Hold the Line', 'Everybody Wants to Rule the World'], notes: [440,494,554,494,440,370,440,494], tempo: 96 },
    { id: 'er2', genre: '80s90s', cat: '80S POP', query: 'I Wanna Dance with Somebody Whitney Houston', title: 'I Wanna Dance with Somebody', artist: 'Whitney Houston', clue: '1987 dancefloor powerhouse anthem', fact: 'It debuted at No. 38 and became Whitney’s fourth consecutive Billboard Hot 100 No. 1 single.', decoys: ['How Will I Know', 'Girls Just Want to Have Fun', 'Take On Me'], notes: [370,440,494,554,494,440,370,440], tempo: 118 },
    { id: 'er3', genre: '80s90s', cat: '80S SYNTH-POP', query: 'Take On Me a-ha', title: 'Take On Me', artist: 'a-ha', clue: '1985 high-note synth hook classic', fact: 'The iconic rotoscoped pencil-sketch music video took roughly 16 weeks and 3,000 hand-drawn frames to finish.', decoys: ['Blinding Lights', 'Blue Monday', 'Tainted Love'], notes: [370,370,294,247,247,330,330,330], tempo: 168 },
    { id: 'er4', genre: '80s90s', cat: '90S POP', query: 'I Want It That Way Backstreet Boys', title: 'I Want It That Way', artist: 'Backstreet Boys', clue: '1999 boy-band karaoke staple', fact: 'Even the band has joked that the chorus lyrics are famously vague — a label rewrite was tried, then dropped.', decoys: ['Bye Bye Bye', 'Everybody', 'Tearin’ Up My Heart'], notes: [370,440,494,440,370,330,370,440], tempo: 100 },
    { id: 'er5', genre: '80s90s', cat: '90S GRUNGE', query: 'Smells Like Teen Spirit Nirvana', title: 'Smells Like Teen Spirit', artist: 'Nirvana', clue: '1991 Seattle alt-rock explosion', fact: 'The title came from graffiti reading "Kurt smells like Teen Spirit," referring to a deodorant brand.', decoys: ['Come as You Are', 'Black Hole Sun', 'Alive'], notes: [175,175,233,208,208,277,175,233], tempo: 116 },
    { id: 'er6', genre: '80s90s', cat: '80S ANTHEM', query: 'Eye of the Tiger Survivor', title: 'Eye of the Tiger', artist: 'Survivor', clue: '1982 boxing movie training classic', fact: 'Sylvester Stallone commissioned it for Rocky III after failing to get licensing rights to Queen’s "Another One Bites the Dust."', decoys: ['The Final Countdown', 'Jump', 'We Are the Champions'], notes: [262,262,233,262,262,208,262,196], tempo: 108 },
    { id: 'er7', genre: '80s90s', cat: '80S POP-ROCK', query: 'Billie Jean Michael Jackson', title: 'Billie Jean', artist: 'Michael Jackson', clue: '1982 iconic bassline & moonwalk anthem', fact: 'Producer Quincy Jones wanted to trim the 29-second drum intro — Michael refused, saying it made him want to dance.', decoys: ['Beat It', 'Thriller', 'Smooth Criminal'], notes: [370,330,370,440,370,330,294,330], tempo: 117 },
    { id: 'er8', genre: '80s90s', cat: '80S POP', query: 'Girls Just Want to Have Fun Cyndi Lauper', title: 'Girls Just Want to Have Fun', artist: 'Cyndi Lauper', clue: '1983 bright, bouncy pop classic', fact: 'It was originally written and recorded in 1979 by Robert Hazard before Cyndi turned it into an upbeat anthem.', decoys: ['Time After Time', 'Like a Virgin', 'Material Girl'], notes: [370,440,494,440,370,330,370,392], tempo: 120 },
    { id: 'er9', genre: '80s90s', cat: '80S NEW WAVE', query: 'Everybody Wants to Rule the World Tears for Fears', title: 'Everybody Wants to Rule the World', artist: 'Tears for Fears', clue: '1985 breezy, nostalgic synth-rock hit', fact: 'The band was hesitant to include it on Songs from the Big Chair until the very end of studio sessions.', decoys: ['Shout', 'Take On Me', 'West End Girls'], notes: [370,440,370,330,294,330,370,440], tempo: 112 },
    { id: 'er10', genre: '80s90s', cat: '90S POP-ROCK', query: 'Wonderwall Oasis', title: 'Wonderwall', artist: 'Oasis', clue: '1995 Britpop acoustic singalong', fact: 'Named after George Harrison’s 1968 solo album Wonderwall Music, it became the first 90s song to pass 1 billion streams.', decoys: ['Champagne Supernova', 'Semi-Charmed Life', 'Closing Time'], notes: [370,370,330,330,294,330,370,330], tempo: 87 },
    { id: 'er11', genre: '80s90s', cat: '90S POP', query: 'Wannabe Spice Girls', title: 'Wannabe', artist: 'Spice Girls', clue: '1996 "tell me what you want" mega-hit', fact: 'The Spice Girls co-wrote the song in about 30 minutes during their very first songwriting session together.', decoys: ['Bye Bye Bye', 'Barbie Girl', 'Say My Name'], notes: [392,392,392,392,494,440,392,330], tempo: 110 },
    { id: 'er12', genre: '80s90s', cat: '90S ALT-ROCK', query: 'Closing Time Semisonic', title: 'Closing Time', artist: 'Semisonic', clue: '1998 "You don’t have to go home..." classic', fact: 'Frontman Dan Wilson actually wrote the song about the impending birth of his first child — not leaving a bar.', decoys: ['Jumper', 'Slide', 'One Headlight'], notes: [392,370,330,294,392,370,330,294], tempo: 92 },
    // Pop / 2000s
    { id: 'pp1', genre: 'pop', cat: '2000S ANTHEM', query: 'Mr. Brightside The Killers', title: 'Mr. Brightside', artist: 'The Killers', clue: '2003 crowd-screaming guitar classic', fact: 'It was the very first song Brandon Flowers and Dave Keuning ever wrote together in Las Vegas.', decoys: ['Somebody Told Me', 'Seven Nation Army', 'Take Me Out'], notes: [554,554,494,494,440,440,494,554], tempo: 148 },
    { id: 'pp2', genre: 'pop', cat: '2000S POP', query: 'Hey Ya! OutKast', title: 'Hey Ya!', artist: 'OutKast', clue: '2003 upbeat party classic • "Shake it like a Polaroid..."', fact: 'The song is secretly in an unusual 22-beat pattern — almost every measure is 4/4 except one sneaky 2/4 bar.', decoys: ['Crazy', 'Ms. Jackson', 'Happy'], notes: [392,392,330,392,440,392,330,294], tempo: 158 },
    { id: 'pp3', genre: 'pop', cat: '2000S R&B', query: 'Yeah! Usher Lil Jon', title: 'Yeah!', artist: 'Usher ft. Lil Jon', clue: '2004 club synth riff classic', fact: 'Producer Lil Jon built the unforgettable crunk synth riff in under an hour and spent 12 weeks atop the Hot 100.', decoys: ['Low', 'In Da Club', 'DJ Got Us Fallin’ in Love'], notes: [330,330,330,370,392,330,294,330], tempo: 105 },
    { id: 'pp4', genre: 'pop', cat: 'POP HIT', query: 'Uptown Funk Mark Ronson Bruno Mars', title: 'Uptown Funk', artist: 'Mark Ronson ft. Bruno Mars', clue: '2014 brassy funk smash hit', fact: 'It took over six months and dozens of recording sessions across Memphis, Toronto, and LA to nail the groove.', decoys: ['24K Magic', 'Can’t Stop the Feeling!', 'Treasure'], notes: [294,294,262,294,349,330,294,262], tempo: 115 },
    { id: 'pp5', genre: 'pop', cat: 'POP HIT', query: 'Shake It Off Taylor Swift', title: 'Shake It Off', artist: 'Taylor Swift', clue: '2014 horn-driven pop earworm', fact: 'Taylor Swift’s 1989 era lead single stayed on the Billboard Hot 100 for 50 consecutive weeks.', decoys: ['Blank Space', 'Call Me Maybe', 'Roar'], notes: [392,392,440,392,330,294,392,440], tempo: 160 },
    { id: 'pp6', genre: 'pop', cat: '2000S POP', query: 'Party in the U.S.A. Miley Cyrus', title: 'Party in the U.S.A.', artist: 'Miley Cyrus', clue: '2009 singalong pop anthem', fact: 'Originally co-written by Jessie J for herself, it was given to Miley Cyrus and became a multi-platinum smash.', decoys: ['Since U Been Gone', 'Firework', 'Teenage Dream'], notes: [370,370,440,370,330,370,440,494], tempo: 96 },
    { id: 'pp7', genre: 'pop', cat: '2000S POP-ROCK', query: 'Since U Been Gone Kelly Clarkson', title: 'Since U Been Gone', artist: 'Kelly Clarkson', clue: '2004 explosive breakup chorus', fact: 'Max Martin and Dr. Luke originally offered the demo to Pink and Hilary Duff before Kelly nailed the high chorus.', decoys: ['Sk8er Boi', 'Before He Cheats', 'Complicated'], notes: [392,440,494,494,440,392,330,392], tempo: 131 },
    { id: 'pp8', genre: 'pop', cat: '2010S POP', query: 'Blinding Lights The Weeknd', title: 'Blinding Lights', artist: 'The Weeknd', clue: '2019 retro-80s synthwave juggernaut', fact: 'Spent 90 weeks on the Billboard Hot 100, breaking the record as the longest-charting top-10 hit of its era.', decoys: ['Starboy', 'Save Your Tears', 'Levitating'], notes: [349,349,311,349,392,262,311,349], tempo: 171 },
    { id: 'pp9', genre: 'pop', cat: '2000S PARTY', query: 'I Gotta Feeling Black Eyed Peas', title: 'I Gotta Feeling', artist: 'Black Eyed Peas', clue: '2009 "tonight’s gonna be a good night" anthem', fact: 'Co-produced by David Guetta, it spent 14 straight weeks at No. 1 and became a bar & wedding staple.', decoys: ['Boom Boom Pow', 'Dynamite', 'Timber'], notes: [392,392,494,494,440,392,330,392], tempo: 128 },
    { id: 'pp10', genre: 'pop', cat: '2010S POP', query: 'Levitating Dua Lipa', title: 'Levitating', artist: 'Dua Lipa', clue: '2020 shimmering disco-pop smash', fact: 'Became the Billboard Hot 100 Year-End No. 1 song of 2021 without ever hitting No. 1 for a single week.', decoys: ['Don’t Start Now', 'Say So', 'Blinding Lights'], notes: [494,440,370,330,370,440,494,554], tempo: 103 },
    { id: 'pp11', genre: 'pop', cat: '2000S POP', query: 'Crazy in Love Beyonce', title: 'Crazy in Love', artist: 'Beyoncé ft. JAY-Z', clue: '2003 blazing brass-horn opener', fact: 'The iconic horn loop samples The Chi-Lites’ 1970 soul track "Are You My Woman? (Tell Me So)."', decoys: ['Single Ladies', 'Toxic', 'Umbrella'], notes: [294,349,392,440,392,349,294,349], tempo: 99 },
    { id: 'pp12', genre: 'pop', cat: '2010S POP', query: 'Shut Up and Dance WALK THE MOON', title: 'Shut Up and Dance', artist: 'WALK THE MOON', clue: '2014 infectious indie-pop dancefloor hit', fact: 'Inspired by a real night frontman Nicholas Petricca spent at an LA bar where his girlfriend told him to stop overthinking.', decoys: ['Best Day of My Life', 'Pumped Up Kicks', 'Cake by the Ocean'], notes: [370,440,494,554,494,440,370,494], tempo: 128 },
    // Country
    { id: 'ct1', genre: 'country', cat: 'COUNTRY CLASSIC', query: 'Friends in Low Places Garth Brooks', title: 'Friends in Low Places', artist: 'Garth Brooks', clue: '1990 barroom chorus staple', fact: 'Garth Brooks sang the scratch demo to pitch it to other artists — then his producer insisted he keep it himself.', decoys: ['Boot Scootin’ Boogie', 'The Dance', 'Chattahoochee'], notes: [440,440,494,440,370,330,370,440], tempo: 108 },
    { id: 'ct2', genre: 'country', cat: 'COUNTRY HIT', query: 'Wagon Wheel Darius Rucker', title: 'Wagon Wheel', artist: 'Darius Rucker', clue: '2013 fiddle-led singalong classic', fact: 'The chorus traces back to a 1973 Bob Dylan studio outtake, later finished by Old Crow Medicine Show.', decoys: ['Chicken Fried', 'Take Me Home, Country Roads', 'Tennessee Whiskey'], notes: [440,494,554,494,440,370,330,440], tempo: 148 },
    { id: 'ct3', genre: 'country', cat: '90S COUNTRY', query: "Man! I Feel Like a Woman! Shania Twain", title: "Man! I Feel Like a Woman!", artist: 'Shania Twain', clue: '1999 high-energy country-pop opener', fact: 'The iconic "Let’s go, girls" opener was an off-the-cuff line that producer Mutt Lange insisted stayed on the track.', decoys: ['Before He Cheats', 'Jolene', 'Redneck Woman'], notes: [466,466,523,466,392,466,523,587], tempo: 126 },
    { id: 'ct4', genre: 'country', cat: 'MODERN COUNTRY', query: 'Tennessee Whiskey Chris Stapleton', title: 'Tennessee Whiskey', artist: 'Chris Stapleton', clue: '2015 soulful slow-burn country hit', fact: 'Stapleton rearranged the country standard into an Etta James–inspired soul groove during a live soundcheck.', decoys: ['Fire Away', 'Fast Car', 'Die a Happy Man'], notes: [440,494,554,440,370,440,494,440], tempo: 84 },
    { id: 'ct5', genre: 'country', cat: 'COUNTRY CLASSIC', query: 'Take Me Home Country Roads John Denver', title: 'Take Me Home, Country Roads', artist: 'John Denver', clue: '1971 "Almost heaven..." singalong anthem', fact: 'The co-writers originally picked Massachusetts for the lyrics before switching to West Virginia for the rhythm.', decoys: ['Sweet Home Alabama', 'Ring of Fire', 'Jolene'], notes: [440,494,554,494,440,370,330,440], tempo: 82 },
    { id: 'ct6', genre: 'country', cat: '2000S COUNTRY', query: 'Before He Cheats Carrie Underwood', title: 'Before He Cheats', artist: 'Carrie Underwood', clue: '2006 fiery Louisville Slugger anthem', fact: 'Became the first country song ever to reach 2 million digital downloads and won two Grammy Awards.', decoys: ['Gunpowder & Lead', 'Need You Now', 'Mama’s Broken Heart'], notes: [370,330,294,330,370,440,370,330], tempo: 148 },
    { id: 'ct7', genre: 'country', cat: 'COUNTRY CLASSIC', query: 'Jolene Dolly Parton', title: 'Jolene', artist: 'Dolly Parton', clue: '1973 acoustic storytelling masterpiece', fact: 'Dolly said the title came from a young red-headed fan asking for an autograph — plus a flirty bank teller.', decoys: ['9 to 5', 'Fancy', 'Coat of Many Colors'], notes: [330,392,440,392,330,294,262,294], tempo: 111 },
    { id: 'ct8', genre: 'country', cat: '2000S COUNTRY', query: 'Chicken Fried Zac Brown Band', title: 'Chicken Fried', artist: 'Zac Brown Band', clue: '2008 cold-beer-on-a-Friday-night hit', fact: 'Originally recorded years earlier, the band re-released it independently in 2008 and launched straight to No. 1.', decoys: ['Toes', 'Knee Deep', 'Cruise'], notes: [392,440,494,392,330,294,330,392], tempo: 170 },
    { id: 'ct9', genre: 'country', cat: '90S COUNTRY', query: 'Chattahoochee Alan Jackson', title: 'Chattahoochee', artist: 'Alan Jackson', clue: '1993 upbeat Georgia summer anthem', fact: 'It won CMA Single and Song of the Year, and its water-skiing music video became a 90s CMT classic.', decoys: ['Boot Scootin’ Boogie', 'Achy Breaky Heart', 'Sold'], notes: [294,330,370,440,370,330,294,247], tempo: 175 },
    { id: 'ct10', genre: 'country', cat: 'MODERN COUNTRY', query: 'Last Night Morgan Wallen', title: 'Last Night', artist: 'Morgan Wallen', clue: '2023 record-breaking country crossover hit', fact: 'Spent 16 non-consecutive weeks at No. 1 on the Billboard Hot 100 — the longest run ever for a solo artist.', decoys: ['Whiskey Glasses', 'Fast Car', 'Beer Never Broke My Heart'], notes: [392,330,294,330,392,440,392,330], tempo: 102 },
    { id: 'ct11', genre: 'country', cat: 'COUNTRY CLASSIC', query: 'Ring of Fire Johnny Cash', title: 'Ring of Fire', artist: 'Johnny Cash', clue: '1963 iconic mariachi-horn country classic', fact: 'Johnny Cash dreamt about adding Mexican horns to the arrangement — a gamble that turned it into his signature hit.', decoys: ['Folsom Prison Blues', 'Walk the Line', 'The Gambler'], notes: [392,494,523,587,523,494,440,392], tempo: 105 },
    { id: 'ct12', genre: 'country', cat: '90S COUNTRY', query: 'Boot Scootin Boogie Brooks & Dunn', title: 'Boot Scootin’ Boogie', artist: 'Brooks & Dunn', clue: '1992 line-dancing honky-tonk staple', fact: 'Written by Ronnie Dunn, it helped ignite the massive 1990s country line-dancing craze nationwide.', decoys: ['Neon Moon', 'My Maria', 'Friends in Low Places'], notes: [330,330,392,440,392,330,294,330], tempo: 130 },
    // Hip-Hop & R&B
    { id: 'hh1', genre: 'hiphop', cat: '90S HIP-HOP', query: 'Jump Around House of Pain', title: 'Jump Around', artist: 'House of Pain', clue: '1992 iconic horn-blast party track', fact: 'The unmistakable opening squeal samples Bob & Earl’s 1963 soul track "Harlem Shuffle."', decoys: ['Hip Hop Hooray', 'Insane in the Brain', 'Bust a Move'], notes: [494,494,392,494,440,392,330,392], tempo: 106 },
    { id: 'hh2', genre: 'hiphop', cat: '2000S HIP-HOP', query: 'In Da Club 50 Cent', title: 'In Da Club', artist: '50 Cent', clue: '2003 birthday-shoutout club anthem', fact: 'Dr. Dre originally produced the beat intending it for the group D12 before 50 Cent jumped on it.', decoys: ['Still D.R.E.', 'Lose Yourself', 'Gold Digger'], notes: [370,370,330,294,330,370,294,330], tempo: 90 },
    { id: 'hh3', genre: 'hiphop', cat: '90S R&B', query: 'This Is How We Do It Montell Jordan', title: 'This Is How We Do It', artist: 'Montell Jordan', clue: '1995 Friday-night classic groove', fact: 'It was Def Jam’s very first R&B signing to hit No. 1 on the Billboard Hot 100, staying there seven weeks.', decoys: ['Return of the Mack', 'No Diggity', 'Poison'], notes: [392,440,494,392,330,392,440,494], tempo: 104 },
    { id: 'hh4', genre: 'hiphop', cat: '2000S HIP-HOP', query: 'Lose Yourself Eminem', title: 'Lose Yourself', artist: 'Eminem', clue: '2002 Oscar-winning hype anthem', fact: 'The first hip-hop song ever to win the Academy Award for Best Original Song (8 Mile, 2002).', decoys: ['Till I Collapse', 'Power', 'Stronger'], notes: [294,294,294,311,294,294,294,262], tempo: 170 },
    { id: 'hh5', genre: 'hiphop', cat: '90S HIP-HOP', query: 'Hypnotize The Notorious B.I.G.', title: 'Hypnotize', artist: 'The Notorious B.I.G.', clue: '1997 unmistakable bouncy bassline classic', fact: 'Samples Herb Alpert’s 1979 instrumental hit "Rise" and debuted at No. 1 on the Billboard Hot 100.', decoys: ['Juicy', 'Mo Money Mo Problems', 'California Love'], notes: [294,349,392,294,262,294,349,294], tempo: 94 },
    { id: 'hh6', genre: 'hiphop', cat: '90S HIP-HOP', query: 'California Love 2Pac Dr. Dre', title: 'California Love', artist: '2Pac ft. Dr. Dre', clue: '1995 West Coast talk-box anthem', fact: 'Originally recorded by Dr. Dre for a solo project before he gifted it to 2Pac right after his release.', decoys: ['Gin and Juice', 'Nuthin’ but a G Thang', 'Regulate'], notes: [294,349,392,349,294,262,294,349], tempo: 92 },
    { id: 'hh7', genre: 'hiphop', cat: '90S R&B', query: 'Return of the Mack Mark Morrison', title: 'Return of the Mack', artist: 'Mark Morrison', clue: '1996 velvet-smooth throwback jam', fact: 'A massive UK No. 1 first, it became a timeless slow-burn US Top-2 hit a year later in 1997.', decoys: ['No Diggity', 'Pony', 'Ignition'], notes: [392,440,494,523,494,440,392,330], tempo: 96 },
    { id: 'hh8', genre: 'hiphop', cat: '90S R&B', query: 'No Diggity Blackstreet Dr. Dre', title: 'No Diggity', artist: 'Blackstreet ft. Dr. Dre', clue: '1996 choppy Bill Withers–sampled groove', fact: 'Built on a chopped sample of Bill Withers’ "Grandma’s Hands" and knocked "Macarena" off No. 1 after 14 weeks.', decoys: ['Return of the Mack', 'Waterfalls', 'Creep'], notes: [247,294,330,370,330,294,247,220], tempo: 89 },
    { id: 'hh9', genre: 'hiphop', cat: '2000S HIP-HOP', query: 'Gold Digger Kanye West Jamie Foxx', title: 'Gold Digger', artist: 'Kanye West ft. Jamie Foxx', clue: '2005 Ray Charles–flipping smash hit', fact: 'Jamie Foxx sang the opening Ray Charles–style hook fresh off winning the Oscar for playing Ray Charles.', decoys: ['Stronger', 'Low', 'Empire State of Mind'], notes: [262,330,392,440,392,330,294,262], tempo: 93 },
    { id: 'hh10', genre: 'hiphop', cat: '2000S R&B', query: 'Crazy Gnarls Barkley', title: 'Crazy', artist: 'Gnarls Barkley', clue: '2006 soulful "I remember when..." smash', fact: 'Became the first song in UK chart history to reach No. 1 based solely on digital downloads.', decoys: ['Hey Ya!', 'Rehab', 'American Boy'], notes: [262,311,349,392,349,311,262,233], tempo: 112 },
    { id: 'hh11', genre: 'hiphop', cat: '90S R&B', query: 'Poison Bell Biv DeVoe', title: 'Poison', artist: 'Bell Biv DeVoe', clue: '1990 New Jack Swing dance classic', fact: 'Spun off by three members of New Edition, it spent 11 weeks in the Hot 100 Top 10.', decoys: ['Motownphilly', 'Rub You the Right Way', 'My Prerogative'], notes: [294,294,330,349,330,294,262,294], tempo: 112 },
    { id: 'hh12', genre: 'hiphop', cat: '2000S HIP-HOP', query: 'Ms. Jackson OutKast', title: 'Ms. Jackson', artist: 'OutKast', clue: '2000 "I am for real" apology classic', fact: 'Inspired by André 3000’s real-life relationship with Erykah Badu — and her mom — earning a Grammy Award.', decoys: ['Hey Ya!', 'Rosa Parks', 'Juicy'], notes: [370,440,494,440,370,330,294,330], tempo: 95 },
    // Bar Singalongs
    { id: 'br1', genre: 'bar', cat: 'BAR SINGALONG', query: 'Sweet Caroline Neil Diamond', title: 'Sweet Caroline', artist: 'Neil Diamond', clue: '1969 "So good! So good! So good!" classic', fact: 'Inspired by a childhood photo of Caroline Kennedy — it has been a Fenway Park 8th-inning tradition since 2002.', decoys: ['Brown Eyed Girl', 'Piano Man', 'Margaritaville'], notes: [392,440,494,523,494,440,392,392], tempo: 126 },
    { id: 'br2', genre: 'bar', cat: 'BAR SINGALONG', query: 'Piano Man Billy Joel', title: 'Piano Man', artist: 'Billy Joel', clue: '1973 harmonica closing-time staple', fact: 'Every character in the song is loosely based on real regulars from the Executive Room bar in Los Angeles.', decoys: ['Uptown Girl', 'Tiny Dancer', 'American Pie'], notes: [392,392,349,330,294,262,294,330], tempo: 112 },
    { id: 'br3', genre: 'bar', cat: 'DISCO / BAR', query: 'September Earth Wind & Fire', title: 'September', artist: 'Earth, Wind & Fire', clue: '1978 brass-funk dance classic', fact: 'Co-writer Allee Willis asked why the lyrics said "ba-de-ya" — Maurice White told her never let a lyric get in the way of a groove.', decoys: ['I Will Survive', 'Superstition', 'Dancing Queen'], notes: [440,494,554,494,440,370,330,370], tempo: 126 },
    { id: 'br4', genre: 'bar', cat: 'BAR SINGALONG', query: 'Brown Eyed Girl Van Morrison', title: 'Brown Eyed Girl', artist: 'Van Morrison', clue: '1967 "sha-la-la" feel-good classic', fact: 'Originally titled "Brown-Skinned Girl," Van Morrison switched one word before pressing the master record.', decoys: ['Margaritaville', 'Sweet Caroline', 'Build Me Up Buttercup'], notes: [392,494,587,523,494,440,392,440], tempo: 150 },
    { id: 'br5', genre: 'bar', cat: 'BAR SINGALONG', query: 'Margaritaville Jimmy Buffett', title: 'Margaritaville', artist: 'Jimmy Buffett', clue: '1977 beach-bar escape anthem', fact: 'Jimmy Buffett wrote the chorus after eating lunch and losing a flip-flop in Austin, Texas — then finished it in Key West.', decoys: ['Cheeseburger in Paradise', 'It’s Five O’Clock Somewhere', 'Brown Eyed Girl'], notes: [294,370,440,392,370,330,294,330], tempo: 127 },
    { id: 'br6', genre: 'bar', cat: 'BAR SINGALONG', query: 'American Pie Don McLean', title: 'American Pie', artist: 'Don McLean', clue: '1971 eight-minute "bye bye Miss..." epic', fact: 'At 8 minutes 36 seconds, it held the record for longest Hot 100 No. 1 song for nearly 50 years.', decoys: ['Piano Man', 'Tiny Dancer', 'Country Roads'], notes: [392,370,330,294,262,294,330,392], tempo: 138 },
    { id: 'br7', genre: 'bar', cat: 'DISCO / BAR', query: 'I Will Survive Gloria Gaynor', title: 'I Will Survive', artist: 'Gloria Gaynor', clue: '1978 powerhouse karaoke anthem', fact: 'Originally buried as the B-side to another single — club DJs flipped the record over and made it a massive hit.', decoys: ['Dancing Queen', 'Stayin’ Alive', 'Respect'], notes: [440,494,523,494,440,392,349,330], tempo: 117 },
    { id: 'br8', genre: 'bar', cat: 'KARAOKE CLASSIC', query: 'Build Me Up Buttercup The Foundations', title: 'Build Me Up Buttercup', artist: 'The Foundations', clue: '1968 upbeat call-and-response favorite', fact: 'A staple at college football games nationwide — especially Wisconsin’s Camp Randall Stadium singalongs.', decoys: ['Sweet Caroline', 'Sugar, Sugar', 'My Girl'], notes: [392,440,523,440,392,330,392,440], tempo: 134 },
    { id: 'br9', genre: 'bar', cat: 'BAR SINGALONG', query: 'Tiny Dancer Elton John', title: 'Tiny Dancer', artist: 'Elton John', clue: '1971 piano-ballad crowd hugger', fact: 'Lyricist Bernie Taupin wrote it about his wife Maxine and the free-spirited California vibe of 1970.', decoys: ['Rocket Man', 'Bennie and the Jets', 'Piano Man'], notes: [262,330,392,523,494,440,392,330], tempo: 72 },
    { id: 'br10', genre: 'bar', cat: 'DISCO / BAR', query: 'Dancing Queen ABBA', title: 'Dancing Queen', artist: 'ABBA', clue: '1976 glistening Swedish pop-disco anthem', fact: 'ABBA’s only Billboard Hot 100 No. 1 hit in the US — played on the eve of Sweden’s royal wedding.', decoys: ['Mamma Mia', 'September', 'I Will Survive'], notes: [440,494,554,494,440,370,330,370], tempo: 101 },
    { id: 'br11', genre: 'bar', cat: 'MOTOWN CLASSIC', query: 'My Girl The Temptations', title: 'My Girl', artist: 'The Temptations', clue: '1964 timeless bassline & finger-snap hit', fact: 'Written by Smokey Robinson for his wife Claudette — its opening bass riff is instantly recognizable worldwide.', decoys: ['Ain’t Too Proud to Beg', 'Stand by Me', 'Respect'], notes: [262,330,392,330,262,294,330,392], tempo: 105 },
    { id: 'br12', genre: 'bar', cat: 'SOUL CLASSIC', query: 'Respect Aretha Franklin', title: 'Respect', artist: 'Aretha Franklin', clue: '1967 R-E-S-P-E-C-T powerhouse anthem', fact: 'Originally recorded by Otis Redding in 1965 — Aretha added the spelling hook and completely reinvented it.', decoys: ['Natural Woman', 'Think', 'I Will Survive'], notes: [262,330,392,440,392,330,262,392], tempo: 115 },
    // Sports & Stadium Anthems
    { id: 'sp1', genre: 'sports', cat: 'HOCKEY GOAL SONG', query: 'Chelsea Dagger The Fratellis', title: 'Chelsea Dagger', artist: 'The Fratellis', clue: 'Chicago hockey goal-horn crowd chant', fact: 'Adopted by the Chicago Blackhawks in 2008, turning the United Center into one of the loudest goal celebrations in sports.', decoys: ['Zombie Nation', 'Brass Bonanza', 'Hey Baby'], notes: [392,392,440,392,523,494,392,440], tempo: 150 },
    { id: 'sp2', genre: 'sports', cat: 'STADIUM ANTHEM', query: 'Seven Nation Army The White Stripes', title: 'Seven Nation Army', artist: 'The White Stripes', clue: '2003 bass-line chant heard in every stadium', fact: 'There’s no bass guitar on the track — Jack White played a semi-acoustic guitar through a pitch-shifter down one octave.', decoys: ['We Will Rock You', 'Crazy Train', 'Thunderstruck'], notes: [330,330,392,330,294,262,247,262], tempo: 120 },
    { id: 'sp3', genre: 'sports', cat: 'STADIUM HYPE', query: 'Thunderstruck AC/DC', title: 'Thunderstruck', artist: 'AC/DC', clue: '1990 rapid-fire electric guitar intro', fact: 'Angus Young recorded the famous intro by actually picking every note (not just tapping) with tape wrapped over the open strings.', decoys: ['Welcome to the Jungle', 'Enter Sandman', 'Iron Man'], notes: [494,330,440,330,494,330,440,330], tempo: 138 },
    { id: 'sp4', genre: 'sports', cat: 'STADIUM CLASSIC', query: 'We Will Rock You Queen', title: 'We Will Rock You', artist: 'Queen', clue: '1977 stomp-stomp-clap arena anthem', fact: 'Brian May wanted a song where crowds could participate without instruments — the band stomped on wooden boards inside an old church.', decoys: ['We Are the Champions', 'Seven Nation Army', 'Crazy Train'], notes: [330,330,392,330,330,392,440,392], tempo: 81 },
    { id: 'sp5', genre: 'sports', cat: 'VICTORY ANTHEM', query: 'We Are the Champions Queen', title: 'We Are the Champions', artist: 'Queen', clue: '1977 championship confetti-drop anthem', fact: 'Often paired directly after "We Will Rock You" on radio — Freddie Mercury wrote it specifically with stadium singalongs in mind.', decoys: ['We Will Rock You', 'Eye of the Tiger', 'All I Do Is Win'], notes: [349,330,349,330,262,294,220,262], tempo: 64 },
    { id: 'sp6', genre: 'sports', cat: 'KICKOFF ANTHEM', query: 'Crazy Train Ozzy Osbourne', title: 'Crazy Train', artist: 'Ozzy Osbourne', clue: '1980 "All aboard!" guitar kickoff riff', fact: 'Randy Rhoads composed the iconic minor-key riff using a heavy metal vibe inspired by classical music scales.', decoys: ['Enter Sandman', 'Thunderstruck', 'Iron Man'], notes: [370,370,554,370,587,370,554,370], tempo: 138 },
    { id: 'sp7', genre: 'sports', cat: 'WALKOUT ANTHEM', query: 'Enter Sandman Metallica', title: 'Enter Sandman', artist: 'Metallica', clue: '1991 heavy riff famous for closing pitchers', fact: 'Served as legendary closer Mariano Rivera’s entrance music at Yankee Stadium for over a decade.', decoys: ['Crazy Train', 'Master of Puppets', 'Thunderstruck'], notes: [165,247,233,220,165,247,233,196], tempo: 123 },
    { id: 'sp8', genre: 'sports', cat: 'NBA INTRO CLASSIC', query: 'Sirius The Alan Parsons Project', title: 'Sirius', artist: 'The Alan Parsons Project', clue: '1982 dramatic arena player-intro theme', fact: 'Famously used as the Chicago Bulls’ starting-lineup intro music during Michael Jordan’s six championship runs.', decoys: ['Zombie Nation', 'Space Jam', 'Jump Around'], notes: [262,262,330,262,392,262,440,262], tempo: 112 },
    { id: 'sp9', genre: 'sports', cat: 'ARENA ANTHEM', query: 'All I Do Is Win DJ Khaled', title: 'All I Do Is Win', artist: 'DJ Khaled', clue: '2010 "everybody’s hands go up!" celebration', fact: 'Became the go-to celebratory chant in locker rooms and arenas nationwide immediately after its release.', decoys: ['Remember the Name', 'Power', 'Till I Collapse'], notes: [294,349,392,349,294,294,349,392], tempo: 150 },
    { id: 'sp10', genre: 'sports', cat: 'ARENA HYPE', query: 'Kernkraft 400 Zombie Nation', title: 'Kernkraft 400', artist: 'Zombie Nation', clue: '1999 stadium synth-chant favorite', fact: 'Originally an underground German techno track, it exploded after becoming Penn State’s iconic White Out chant.', decoys: ['Sandstorm', 'Chelsea Dagger', 'Sirius'], notes: [330,330,392,330,294,262,294,330], tempo: 140 },
    { id: 'sp11', genre: 'sports', cat: 'PREGAME HYPE', query: 'Sandstorm Darude', title: 'Sandstorm', artist: 'Darude', clue: '1999 rapid-fire electronic hype anthem', fact: 'South Carolina football turned this Finnish techno track into one of college football’s wildest pregame traditions.', decoys: ['Kernkraft 400', 'Levels', 'Seven Nation Army'], notes: [247,247,247,247,247,330,294,220], tempo: 136 },
    { id: 'sp12', genre: 'sports', cat: 'BASEBALL CLASSIC', query: 'Take Me Out to the Ball Game', title: 'Take Me Out to the Ball Game', artist: 'Jack Norworth', clue: '1908 7th-inning stretch ballpark anthem', fact: 'Neither writer Jack Norworth nor composer Albert Von Tilzer had ever attended a baseball game when they wrote it.', decoys: ['Sweet Caroline', 'Go Cubs Go', 'Centerfield'], notes: [262,523,440,392,330,392,294,262], tempo: 150 },
    // Holiday
    { id: 'hl1', genre: 'holiday', cat: 'HOLIDAY HIT', query: 'All I Want for Christmas Is You Mariah Carey', title: 'All I Want for Christmas Is You', artist: 'Mariah Carey', clue: '1994 modern December chart-topper', fact: 'Written and composed in about 15 minutes — it hit No. 1 on the Hot 100 25 years after release in 2019.', decoys: ['Last Christmas', 'Santa Tell Me', 'Rockin’ Around the Christmas Tree'], notes: [392,494,587,659,587,494,440,392], tempo: 150 },
    { id: 'hl2', genre: 'holiday', cat: 'HOLIDAY CLASSIC', query: 'Jingle Bell Rock Bobby Helms', title: 'Jingle Bell Rock', artist: 'Bobby Helms', clue: '1957 upbeat swing holiday favorite', fact: 'Originally released two days before Thanksgiving 1957, it re-enters the US charts almost every December.', decoys: ['Jingle Bells', 'Sleigh Ride', 'Feliz Navidad'], notes: [523,523,523,494,494,494,440,494], tempo: 120 },
    { id: 'hl3', genre: 'holiday', cat: '80S HOLIDAY', query: 'Last Christmas Wham!', title: 'Last Christmas', artist: 'Wham!', clue: '1984 synth-pop winter classic', fact: 'George Michael wrote and recorded it in his childhood bedroom and donated early royalties to Ethiopian famine relief.', decoys: ['Wonderful Christmastime', 'Blue Christmas', 'White Christmas'], notes: [554,554,494,370,440,554,554,494], tempo: 108 },
    { id: 'hl4', genre: 'holiday', cat: 'HOLIDAY CLASSIC', query: 'Rockin Around the Christmas Tree Brenda Lee', title: 'Rockin’ Around the Christmas Tree', artist: 'Brenda Lee', clue: '1958 rocking holiday standard', fact: 'Brenda Lee was only 13 years old when she recorded it — it finally hit No. 1 on the Hot 100 65 years later in 2023.', decoys: ['Jingle Bell Rock', 'Holly Jolly Christmas', 'Sleigh Ride'], notes: [392,440,494,523,440,392,330,392], tempo: 140 },
    { id: 'hl5', genre: 'holiday', cat: 'HOLIDAY CLASSIC', query: 'Feliz Navidad Jose Feliciano', title: 'Feliz Navidad', artist: 'José Feliciano', clue: '1970 bilingual holiday singalong', fact: 'Has just 20 words total — 6 in Spanish and 14 in English — making it one of the most universal holiday songs ever.', decoys: ['Jingle Bell Rock', 'Frosty the Snowman', 'White Christmas'], notes: [392,523,494,440,392,392,440,494], tempo: 148 },
    { id: 'hl6', genre: 'holiday', cat: 'HOLIDAY CLASSIC', query: 'A Holly Jolly Christmas Burl Ives', title: 'A Holly Jolly Christmas', artist: 'Burl Ives', clue: '1964 Rudolph TV special favorite', fact: 'Written by Johnny Marks — the same songwriter behind "Rudolph the Red-Nosed Reindeer" and "Rockin’ Around the Christmas Tree."', decoys: ['Silver Bells', 'Sleigh Ride', 'It’s the Most Wonderful Time'], notes: [330,392,440,392,330,262,294,330], tempo: 142 },
    { id: 'hl7', genre: 'holiday', cat: 'HOLIDAY CLASSIC', query: 'Its the Most Wonderful Time of the Year Andy Williams', title: 'It’s the Most Wonderful Time of the Year', artist: 'Andy Williams', clue: '1963 grand waltz-time holiday classic', fact: 'Recorded for Andy Williams’ first Christmas album and featured in countless holiday movies and ads ever since.', decoys: ['White Christmas', 'Let It Snow', 'Santa Claus Is Comin’ to Town'], notes: [392,440,494,523,587,523,440,392], tempo: 132 },
    { id: 'hl8', genre: 'holiday', cat: 'HOLIDAY POP', query: 'Wonderful Christmastime Paul McCartney', title: 'Wonderful Christmastime', artist: 'Paul McCartney', clue: '1979 bouncy synth-bell holiday staple', fact: 'Paul McCartney recorded almost every instrument himself during his solo McCartney II studio sessions.', decoys: ['Last Christmas', 'Happy Xmas', 'Sleigh Ride'], notes: [392,494,523,494,392,330,392,440], tempo: 95 },
    { id: 'hl9', genre: 'holiday', cat: 'HOLIDAY CLASSIC', query: 'Let It Snow Dean Martin', title: 'Let It Snow! Let It Snow! Let It Snow!', artist: 'Dean Martin', clue: '1959 cozy fireside holiday standard', fact: 'Actually written in July 1945 during a blistering heatwave in Hollywood — and it never mentions Christmas.', decoys: ['White Christmas', 'Silver Bells', 'Winter Wonderland'], notes: [392,494,523,494,440,392,330,392], tempo: 132 },
    { id: 'hl10', genre: 'holiday', cat: 'HOLIDAY HIT', query: 'Underneath the Tree Kelly Clarkson', title: 'Underneath the Tree', artist: 'Kelly Clarkson', clue: '2013 upbeat modern holiday banger', fact: 'Co-written by Kelly Clarkson and Greg Kurstin, it has become the biggest 21st-century US holiday hit after Mariah.', decoys: ['Santa Tell Me', 'All I Want for Christmas Is You', 'Last Christmas'], notes: [392,440,494,523,587,523,494,440], tempo: 159 },
    { id: 'hl11', genre: 'holiday', cat: 'HOLIDAY CLASSIC', query: 'White Christmas Bing Crosby', title: 'White Christmas', artist: 'Bing Crosby', clue: '1942 best-selling physical single ever', fact: 'Guinness World Records recognizes Bing Crosby’s version as the best-selling physical single of all time (50M+ copies).', decoys: ['Silver Bells', 'Silent Night', 'Let It Snow'], notes: [330,349,330,294,330,370,392,440], tempo: 84 },
    { id: 'hl12', genre: 'holiday', cat: 'MODERN HOLIDAY', query: 'Santa Tell Me Ariana Grande', title: 'Santa Tell Me', artist: 'Ariana Grande', clue: '2014 breezy sleigh-bell pop classic', fact: 'Released as a single in November 2014, it climbs back into the Billboard Top 10 almost every December.', decoys: ['All I Want for Christmas Is You', 'Underneath the Tree', 'Mistletoe'], notes: [392,440,494,440,392,330,370,392], tempo: 192 }
];

if (!globalThis.__mbTuneCache) globalThis.__mbTuneCache = new Map();

function shuffleArr(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

async function resolveTuneAudio(song) {
    if (!song || !song.query) return { previewUrl: '', artwork: '', album: '', year: '' };
    const cached = globalThis.__mbTuneCache.get(song.id);
    if (cached && cached.previewUrl) return cached;
    try {
        const ctrl = new AbortController();
        const tid = setTimeout(() => ctrl.abort(), 3800);
        const url = `https://itunes.apple.com/search?term=${encodeURIComponent(song.query)}&entity=song&limit=6`;
        const resp = await fetch(url, { signal: ctrl.signal });
        clearTimeout(tid);
        if (!resp.ok) return { previewUrl: '', artwork: '', album: '', year: '' };
        const data = await resp.json();
        const withPrev = (data.results || []).filter((r) => r && r.previewUrl);
        const wantTitle = String(song.title || '').toLowerCase().replace(/[’']/g, "'").trim();
        const isAlt = (r) => /\b(remix|club mix|instrumental|karaoke|tribute|cover|live|acoustic|sped up|slowed)\b/i.test(String(r.trackName || '') + ' ' + String(r.collectionName || ''));
        const hit = withPrev.find((r) => String(r.trackName || '').toLowerCase().replace(/[’']/g, "'").trim() === wantTitle && !isAlt(r))
            || withPrev.find((r) => !isAlt(r))
            || withPrev[0];
        if (!hit) return { previewUrl: '', artwork: '', album: '', year: '' };
        const out = {
            previewUrl: String(hit.previewUrl || ''),
            artwork: String(hit.artworkUrl100 || '').replace('100x100bb', '600x600bb'),
            album: String(hit.collectionName || '').replace(/\s*\((Deluxe|Remaster|Expanded|Single)[^)]*\)/gi, '').trim(),
            year: String(hit.releaseDate || '').slice(0, 4)
        };
        globalThis.__mbTuneCache.set(song.id, out);
        return out;
    } catch (_) {
        return { previewUrl: '', artwork: '', album: '', year: '' };
    }
}

async function buildTuneQuestion(genreRaw, prevId, recentIds = [], optsCfg = {}) {
    const genre = TUNE_GENRES.some((g) => g.id === genreRaw) ? genreRaw : 'all';
    let pool = genre === 'all' ? TUNE_DECK : TUNE_DECK.filter((s) => s.genre === genre);
    if (!pool.length) pool = TUNE_DECK;
    const recentSet = new Set(Array.isArray(recentIds) ? recentIds : []);
    if (prevId) recentSet.add(prevId);
    let avail = pool.filter((s) => !recentSet.has(s.id));
    if (!avail.length) avail = pool.length > 1 ? pool.filter((s) => s.id !== prevId) : pool;
    const song = avail[Math.floor(Math.random() * avail.length)];
    const roundNum = Math.max(1, Number(optsCfg.roundNum) || 1);
    const mode = optsCfg.forceMode || (roundNum % 3 === 0 ? 'artist' : 'song');
    const isDouble = roundNum % 5 === 0;
    let opts, ans, promptLabel;
    if (mode === 'artist') {
        const sameGenreArtists = Array.from(new Set(pool.filter((s) => s.artist !== song.artist).map((s) => s.artist)));
        const allOtherArtists = Array.from(new Set(TUNE_DECK.filter((s) => s.artist !== song.artist).map((s) => s.artist)));
        const artistPool = sameGenreArtists.length >= 3 ? shuffleArr(sameGenreArtists) : shuffleArr(allOtherArtists);
        opts = shuffleArr([song.artist, ...artistPool.slice(0, 3)]);
        ans = opts.indexOf(song.artist);
        promptLabel = 'WHO SINGS THIS SONG?';
    } else {
        opts = shuffleArr([song.title, ...song.decoys.slice(0, 3)]);
        ans = opts.indexOf(song.title);
        promptLabel = 'NAME THAT SONG!';
    }
    const media = await resolveTuneAudio(song);
    return {
        id: song.id, genre: song.genre, cat: song.cat, clue: song.clue,
        title: song.title, artist: song.artist, fact: song.fact || '',
        mode, isDouble, promptLabel,
        opts, ans: ans >= 0 ? ans : 0,
        notes: song.notes, tempo: song.tempo,
        previewUrl: media.previewUrl, artwork: media.artwork,
        album: media.album || '', year: media.year || ''
    };
}

const POLL_CATS = [
    { id: 'all', label: 'All Topics' },
    { id: 'chicago', label: 'Chicago' },
    { id: 'sports', label: 'Sports Debate' },
    { id: 'food', label: 'Food & Drink' },
    { id: 'music', label: 'Music & Pop' },
    { id: 'bar', label: 'Bar Night' },
    { id: 'wyr', label: 'Would You Rather' }
];
const POLL_DECK = [
    // Chicago
    { id: 'pl1', cat: 'chicago', catLabel: 'CHICAGO', q: 'Greatest Chicago sports dynasty?', opts: ['90s Bulls', '2010s Blackhawks', '85 Bears', '2016 Cubs'] },
    { id: 'pl2', cat: 'chicago', catLabel: 'CHICAGO', q: 'Best stadium food at the game?', opts: ['Chicago Hot Dog', 'Italian Beef', 'Loaded Nachos', 'Garlic Fries'] },
    { id: 'pl3', cat: 'chicago', catLabel: 'CHICAGO', q: 'Most painful Chicago playoff heartbreak?', opts: ['Double Doink', 'Bartman Game', 'D-Rose Injury', 'OT Game 7 Loss'] },
    { id: 'pl4', cat: 'chicago', catLabel: 'CHICAGO', q: 'Best Chicago pizza style?', opts: ['Tavern Thin', 'Deep Dish', 'Stuffed Pie', 'Detroit Square'] },
    { id: 'pl5', cat: 'chicago', catLabel: 'CHICAGO', q: 'Italian Beef — how do you order it?', opts: ['Dipped & Hot', 'Wet & Sweet', 'Dry & Hot', 'Combo w/ Sausage'] },
    { id: 'pl6', cat: 'chicago', catLabel: 'CHICAGO', q: 'Most iconic Chicago venue?', opts: ['Wrigley Field', 'United Center', 'Soldier Field', 'Guaranteed Rate'] },
    // Sports Debate
    { id: 'pl7', cat: 'sports', catLabel: 'SPORTS DEBATE', q: 'Best sport to watch live at a bar?', opts: ['NFL Sundays', 'March Madness', 'Playoff Hockey', 'UFC Fight Night'] },
    { id: 'pl8', cat: 'sports', catLabel: 'SPORTS DEBATE', q: 'All-time basketball GOAT?', opts: ['Michael Jordan', 'LeBron James', 'Kobe Bryant', 'Kareem Abdul-Jabbar'] },
    { id: 'pl9', cat: 'sports', catLabel: 'SPORTS DEBATE', q: 'Most exciting overtime format?', opts: ['College Football OT', 'NHL 3-on-3', 'MLB Extras', 'World Cup PKs'] },
    { id: 'pl10', cat: 'sports', catLabel: 'SPORTS DEBATE', q: 'Hardest trophy to win in sports?', opts: ['Stanley Cup', 'Super Bowl', 'World Series', 'NBA Finals'] },
    { id: 'pl11', cat: 'sports', catLabel: 'SPORTS DEBATE', q: 'Who wins a hypothetical 1-on-1?', opts: ['Prime Shaq', 'Prime MJ', 'Prime Steph', 'Prime KD'] },
    { id: 'pl12', cat: 'sports', catLabel: 'SPORTS DEBATE', q: 'Best annual sporting event?', opts: ['Super Bowl Sunday', 'Masters Weekend', 'Daytona 500', 'MLB Opening Day'] },
    // Food & Drink
    { id: 'pl13', cat: 'food', catLabel: 'FOOD & DRINK', q: 'Best bar watch-party drink?', opts: ['Ice Cold Draft', 'Old Fashioned', 'Bloody Mary', 'Domestic Pitcher'] },
    { id: 'pl14', cat: 'food', catLabel: 'FOOD & DRINK', q: 'Ultimate wing flavor?', opts: ['Classic Buffalo', 'Garlic Parm', 'Lemon Pepper', 'Honey BBQ'] },
    { id: 'pl15', cat: 'food', catLabel: 'FOOD & DRINK', q: 'Ranch or Blue Cheese with wings?', opts: ['Ranch All Day', 'Blue Cheese Only', 'Both Please', 'Plain / Dry'] },
    { id: 'pl16', cat: 'food', catLabel: 'FOOD & DRINK', q: 'Best shareable table appetizer?', opts: ['Cheese Curds', 'Loaded Nachos', 'Mozzarella Sticks', 'Giant Pretzel'] },
    { id: 'pl17', cat: 'food', catLabel: 'FOOD & DRINK', q: 'Top late-night post-bar food?', opts: ['Tacos', 'Pizza Slice', 'Burger & Fries', 'Diner Breakfast'] },
    { id: 'pl18', cat: 'food', catLabel: 'FOOD & DRINK', q: 'Go-to celebratory shot?', opts: ['Tequila', 'Fireball', 'Jameson', 'Green Tea'] },
    // Music & Pop
    { id: 'pl19', cat: 'music', catLabel: 'MUSIC & POP', q: 'Greatest jukebox era?', opts: ['80s Classic Rock', '90s Hip-Hop/Grunge', '2000s Throwbacks', 'Modern Hits'] },
    { id: 'pl20', cat: 'music', catLabel: 'MUSIC & POP', q: 'Best bar sing-along anthem?', opts: ['Don’t Stop Believin’', 'Sweet Caroline', 'Mr. Brightside', 'Bohemian Rhapsody'] },
    { id: 'pl21', cat: 'music', catLabel: 'MUSIC & POP', q: 'Best sports movie of all time?', opts: ['Rudy', 'Miracle', 'Major League', 'Remember the Titans'] },
    { id: 'pl22', cat: 'music', catLabel: 'MUSIC & POP', q: 'Greatest TV sitcom ever?', opts: ['Seinfeld', 'The Office', 'Friends', 'Cheers'] },
    { id: 'pl23', cat: 'music', catLabel: 'MUSIC & POP', q: 'Dream stadium halftime show?', opts: ['Metallica', 'Drake', 'Foo Fighters', 'Snoop & Dre'] },
    { id: 'pl24', cat: 'music', catLabel: 'MUSIC & POP', q: 'Best karaoke opener?', opts: ['Friends in Low Places', 'Livin’ on a Prayer', 'I Will Survive', 'Don’t Stop Me Now'] },
    // Bar Night
    { id: 'pl25', cat: 'bar', catLabel: 'BAR NIGHT', q: 'Favorite bar game here?', opts: ['Trivia Night', 'Derby Horse Race', 'Lucky Keno', 'Bar Bingo'] },
    { id: 'pl26', cat: 'bar', catLabel: 'BAR NIGHT', q: 'Best night of the week to go out?', opts: ['Thursday', 'Friday', 'Saturday', 'Sunday Funday'] },
    { id: 'pl27', cat: 'bar', catLabel: 'BAR NIGHT', q: 'Next music vibe for the bar?', opts: ['90s Rock', 'Country Party', 'Throwback Hip-Hop', 'Classic Hits'] },
    { id: 'pl28', cat: 'bar', catLabel: 'BAR NIGHT', q: 'Ideal bar TV volume?', opts: ['Game Audio UP', 'Music Over TV', 'Half & Half', 'Captions Only'] },
    { id: 'pl29', cat: 'bar', catLabel: 'BAR NIGHT', q: 'Greatest classic pub activity?', opts: ['Darts', 'Pool Table', 'Shuffleboard', 'Golden Tee'] },
    { id: 'pl30', cat: 'bar', catLabel: 'BAR NIGHT', q: 'Next big theme night idea?', opts: ['80s Night', 'Country Night', 'Sports Trivia Cup', 'Karaoke Showdown'] },
    // Would You Rather
    { id: 'pl31', cat: 'wyr', catLabel: 'WOULD YOU RATHER', q: 'Free for a year: which do you pick?', opts: ['Free Draft Beer', 'Free Bar Food', 'Free Uber Rides', 'Free Game Tickets'] },
    { id: 'pl32', cat: 'wyr', catLabel: 'WOULD YOU RATHER', q: 'Pick one superpower for game day?', opts: ['Predict Final Score', 'Skip Every Line', 'Never Lose a Bet', 'Teleport Home Safe'] },
    { id: 'pl33', cat: 'wyr', catLabel: 'WOULD YOU RATHER', q: 'Season tickets: which spot?', opts: ['50-Yard Line', 'Courtside Row 1', 'Behind Home Plate', 'On the Glass'] },
    { id: 'pl34', cat: 'wyr', catLabel: 'WOULD YOU RATHER', q: 'Your team wins a ring, OR...', opts: ['Championship Parade', 'Free Open Bar Tab', 'Win $10K Parlay', 'Rival Loses Every Game'] },
    { id: 'pl35', cat: 'wyr', catLabel: 'WOULD YOU RATHER', q: 'Give up forever:', opts: ['Hot Sauce', 'Cheese', 'Bacon', 'Garlic'] },
    { id: 'pl36', cat: 'wyr', catLabel: 'WOULD YOU RATHER', q: 'Ultimate weekend getaway?', opts: ['Vegas Sportsbook', 'Tailgate Roadtrip', 'Beach Resort', 'Cabin in the Woods'] }
];
function defaultPollsState() {
    return {
        round: 1,
        idx: 0,
        catFilter: 'all',
        closed: false,
        scored: false,
        q: POLL_DECK[0],
        votes: {},
        history: [POLL_DECK[0].id],
        lastWinners: [],
        lastEventAt: 0
    };
}
function normalizePolls(pl) {
    const base = defaultPollsState();
    const cur = (pl && typeof pl === 'object') ? pl : {};
    const q = (cur.q && typeof cur.q === 'object' && Array.isArray(cur.q.opts) && cur.q.opts.length >= 2) ? cur.q : base.q;
    return {
        round: Math.max(1, Number(cur.round) || 1),
        idx: Number.isFinite(Number(cur.idx)) ? Number(cur.idx) : 0,
        catFilter: POLL_CATS.some((c) => c.id === cur.catFilter) ? cur.catFilter : 'all',
        closed: !!cur.closed,
        scored: !!cur.scored,
        q,
        votes: (cur.votes && typeof cur.votes === 'object') ? cur.votes : {},
        history: Array.isArray(cur.history) ? cur.history.slice(-18) : [q.id || 'pl1'],
        lastWinners: Array.isArray(cur.lastWinners) ? cur.lastWinners.slice(0, 8) : [],
        lastEventAt: Number(cur.lastEventAt || 0)
    };
}
function pickNextPoll(cur, catFilter) {
    const pool = catFilter && catFilter !== 'all' ? POLL_DECK.filter((p) => p.cat === catFilter) : POLL_DECK;
    const src = pool.length ? pool : POLL_DECK;
    const histSet = new Set(cur.history || []);
    let avail = src.filter((p) => !histSet.has(p.id));
    if (!avail.length) avail = src.filter((p) => p.id !== cur.q?.id);
    if (!avail.length) avail = src;
    const picked = avail[Math.floor(Math.random() * avail.length)];
    return { picked, idx: POLL_DECK.indexOf(picked) };
}

const DERBY_HORSES = [
    { id: 0, name: 'WINDY CITY',    color: '#dc2626', text: '#ffffff', num: 1, odds: '3-1' },  // 1 Red
    { id: 1, name: 'SOLDIER FIELD', color: '#f8fafc', text: '#0b1220', num: 2, odds: '4-1' },  // 2 White
    { id: 2, name: 'GOLD COAST',    color: '#1d4ed8', text: '#ffffff', num: 3, odds: '5-1' },  // 3 Blue
    { id: 3, name: 'WRIGLEY IVY',   color: '#facc15', text: '#0b1220', num: 4, odds: '6-1' },  // 4 Yellow
    { id: 4, name: 'LAKEFRONT',     color: '#15803d', text: '#ffffff', num: 5, odds: '7-1' },  // 5 Green
    { id: 5, name: 'MADHOUSE',      color: '#111827', text: '#facc15', num: 6, odds: '8-1' },  // 6 Black w/ Gold
    { id: 6, name: 'SOUTH SIDE',    color: '#ea580c', text: '#0b1220', num: 7, odds: '10-1' }, // 7 Orange
    { id: 7, name: 'MIDNIGHT BAR',  color: '#ec4899', text: '#0b1220', num: 8, odds: '12-1' }  // 8 Pink
];
const DERBY_NAME_POOL = [
    'WINDY CITY','SOLDIER FIELD','GOLD COAST','WRIGLEY IVY','LAKEFRONT','MADHOUSE','SOUTH SIDE','MIDNIGHT BAR',
    'COLD DRAFT','LAST CALL','BLUE RIBBON','BOURBON TRAIL','GREEN LIGHT','IRON BRIDGE','LONGSHOT LOU','VELVET ROPES',
    'NEON NIGHTS','SHOT CLOCK','BUZZER BEATER','OVERTIME KID','7TH INNING','RED LINE','OLD STYLE','SECOND CITY',
    'NORTH SHORE','HARBOR LIGHT','CHECKERED FLAG','WILD CARD','LUCKY SEVEN','HIGH ROLLER','FAST TRACK','PHOTO FINISH',
    'DARK HORSE','CROWN ROYALTY','HAPPY HOUR','TAP ROOM','BAR STOOL BOB','TRIPLE CROWN','GOLD RUSH','THUNDERSTRUCK',
    'LIGHTNING ROD','STEEL CURTAIN','FULL THROTTLE','FIREBALL FLY','SILVER STREAK','HOME STRETCH','VICTORY LAP','NIGHTCAP'
];
const DERBY_ODDS_POOL = ['2-1','3-1','7-2','4-1','5-1','6-1','7-1','8-1','9-1','10-1','12-1','15-1'];
const DERBY_TRACK_THEMES = ['turf', 'dirt', 'mud'];
function sanitizeTrackTheme(raw) {
    const t = String(raw || 'turf').toLowerCase().trim();
    return DERBY_TRACK_THEMES.includes(t) ? t : 'turf';
}
function sanitizeCustomHorses(raw) {
    const arr = Array.isArray(raw) ? raw : (typeof raw === 'string' ? raw.split(/[,\n]+/) : []);
    const out = [];
    const seen = new Set();
    for (const item of arr) {
        const clean = String(item || '').replace(/[^\w\s\-'&.!]/g, '').replace(/\s+/g, ' ').trim().toUpperCase().slice(0, 16);
        if (clean && !seen.has(clean)) { seen.add(clean); out.push(clean); }
        if (out.length >= 16) break;
    }
    return out;
}
function parseHorseOdds(oddsStr) {
    const s = String(oddsStr || '4-1').trim();
    const parts = s.split(/[-\/:]/);
    if (parts.length === 2) {
        const a = parseFloat(parts[0]), b = parseFloat(parts[1]);
        if (Number.isFinite(a) && Number.isFinite(b) && b > 0 && a >= 0) return a / b;
    }
    const v = parseFloat(s);
    return Number.isFinite(v) && v >= 0 ? v : 4;
}
function calcDerbyPayouts(oddsStr) {
    const mult = parseHorseOdds(oddsStr);
    const win = Math.round(100 + mult * 25);
    return { win, place: Math.round(win * 0.5), show: Math.round(win * 0.25) };
}
function weightedDerbyOrder(horses) {
    const rem = (horses || DERBY_HORSES).map((h, i) => ({
        idx: i,
        w: 1 / (parseHorseOdds(h && h.odds) + 1.25)
    }));
    const out = [];
    while (rem.length) {
        let tot = 0;
        for (let i = 0; i < rem.length; i++) tot += rem[i].w;
        let r = Math.random() * tot;
        let pick = rem.length - 1;
        for (let i = 0; i < rem.length; i++) {
            r -= rem[i].w;
            if (r <= 0) { pick = i; break; }
        }
        out.push(rem.splice(pick, 1)[0].idx);
    }
    return out;
}
function rollDerbyHorses(prevHorses, customNames = []) {
    const prevSet = new Set((prevHorses || []).map((h) => String(h.name || '').toUpperCase()));
    const cleanCustom = sanitizeCustomHorses(customNames);
    const customPicked = shuffleArr(cleanCustom).slice(0, DERBY_HORSES.length);
    let basePool = DERBY_NAME_POOL.filter((n) => !prevSet.has(n) && !customPicked.includes(n));
    if (basePool.length < DERBY_HORSES.length) basePool = DERBY_NAME_POOL.filter((n) => !customPicked.includes(n));
    basePool = shuffleArr(basePool);
    const names = shuffleArr([...customPicked, ...basePool.slice(0, Math.max(0, DERBY_HORSES.length - customPicked.length))]).slice(0, DERBY_HORSES.length);
    const odds = DERBY_ODDS_POOL.slice().sort(() => Math.random() - 0.5).slice(0, DERBY_HORSES.length).sort((a, b) => parseHorseOdds(a) - parseHorseOdds(b));
    const oddsShuf = shuffleArr(odds);
    return DERBY_HORSES.map((slot, i) => ({ ...slot, name: names[i] || slot.name, odds: oddsShuf[i] }));
}

const WHEEL_COLORS = ['#dc2626', '#15803d', '#ca8a04', '#2563eb', '#7c3aed', '#ea580c', '#0f766e', '#db2777', '#4f46e5', '#0891b2', '#65a30d', '#475569'];
const WHEEL_PRESETS = {
    happy_hour: {
        name: 'Happy Hour',
        slices: [
            { label: 'FREE APP', color: '#dc2626', weight: 1 },
            { label: '$2 OFF DRAFT', color: '#15803d', weight: 2 },
            { label: 'HOUSE SHOT', color: '#ca8a04', weight: 1 },
            { label: 'SPIN AGAIN', color: '#2563eb', weight: 2 },
            { label: '50% OFF TAB', color: '#7c3aed', weight: 1 },
            { label: 'FREE WINGS', color: '#ea580c', weight: 1 },
            { label: 'BAR MERCH', color: '#0f766e', weight: 1 },
            { label: 'HIGH FIVE', color: '#475569', weight: 2 }
        ]
    },
    gameday: {
        name: 'Game Day Specials',
        slices: [
            { label: 'TD SHOT', color: '#dc2626', weight: 1 },
            { label: 'BOGO WINGS', color: '#ea580c', weight: 1 },
            { label: '$3 DOMESTIC', color: '#15803d', weight: 2 },
            { label: 'FREE NACHOS', color: '#ca8a04', weight: 1 },
            { label: '2X POINTS', color: '#7c3aed', weight: 2 },
            { label: 'SPIN AGAIN', color: '#2563eb', weight: 2 },
            { label: '$25 BAR TAB', color: '#0f766e', weight: 1 },
            { label: 'LOUD CHEER', color: '#475569', weight: 1 }
        ]
    },
    tab_raffle: {
        name: 'Tab & Swag Raffle',
        slices: [
            { label: '$50 BAR TAB', color: '#ca8a04', weight: 1 },
            { label: '$25 BAR TAB', color: '#15803d', weight: 2 },
            { label: '$10 BAR TAB', color: '#2563eb', weight: 3 },
            { label: 'BAR T-SHIRT', color: '#dc2626', weight: 2 },
            { label: 'FREE PITCHER', color: '#ea580c', weight: 1 },
            { label: 'FREE PIZZA', color: '#db2777', weight: 1 },
            { label: 'MYSTERY PRIZE', color: '#7c3aed', weight: 1 },
            { label: 'SPIN AGAIN', color: '#0f766e', weight: 2 }
        ]
    },
    party_dare: {
        name: 'Party & Trivia Bonus',
        slices: [
            { label: 'PICK NEXT SONG', color: '#2563eb', weight: 2 },
            { label: 'TRIVIA +500', color: '#ca8a04', weight: 1 },
            { label: 'GROUP CHEERS', color: '#15803d', weight: 2 },
            { label: 'FREE SHOT', color: '#dc2626', weight: 1 },
            { label: 'BARTENDER PICK', color: '#7c3aed', weight: 1 },
            { label: 'STEAL A PRIZE', color: '#ea580c', weight: 1 },
            { label: 'HIGH FIVE', color: '#475569', weight: 1 },
            { label: 'SPIN AGAIN', color: '#0f766e', weight: 2 }
        ]
    }
};
const DEFAULT_WHEEL_SLICES = WHEEL_PRESETS.happy_hour.slices;
function sanitizeWheelSlices(raw) {
    if (!Array.isArray(raw)) return DEFAULT_WHEEL_SLICES.map((s) => ({ ...s }));
    const cleaned = raw.slice(0, 12).map((s, i) => ({
        label: String(typeof s === 'string' ? s : (s?.label || `PRIZE ${i + 1}`)).trim().slice(0, 18).toUpperCase() || `PRIZE ${i + 1}`,
        color: /^#[0-9a-f]{3,8}$/i.test(String(s?.color || '')) ? String(s.color) : WHEEL_COLORS[i % WHEEL_COLORS.length],
        weight: Math.max(1, Math.min(5, Math.floor(Number(s?.weight) || 1)))
    }));
    return cleaned.length >= 2 ? cleaned : DEFAULT_WHEEL_SLICES.map((s) => ({ ...s }));
}
function defaultWheelState() {
    return {
        preset: 'happy_hour',
        slices: DEFAULT_WHEEL_SLICES.map((s) => ({ ...s })),
        lastIdx: -1,
        spins: 0,
        targetAngle: 0,
        spinStartedAt: 0,
        spinDurationMs: 4600,
        removeOnWin: false,
        winnerPlayer: null,
        claimCode: '',
        history: []
    };
}
function normalizeWheel(wh) {
    const base = defaultWheelState();
    const out = { ...base, ...(wh || {}) };
    out.slices = sanitizeWheelSlices(out.slices);
    out.lastIdx = Number.isFinite(Number(out.lastIdx)) && Number(out.lastIdx) < out.slices.length ? Number(out.lastIdx) : -1;
    out.spins = Math.max(0, Math.floor(Number(out.spins) || 0));
    out.targetAngle = Number(out.targetAngle) || 0;
    out.spinStartedAt = Number(out.spinStartedAt) || 0;
    out.spinDurationMs = 4600;
    out.removeOnWin = !!out.removeOnWin;
    if (!Array.isArray(out.history)) out.history = [];
    out.preset = WHEEL_PRESETS[out.preset] ? out.preset : (out.preset === 'custom' ? 'custom' : 'happy_hour');
    return out;
}
function pickWeightedSliceIdx(slices) {
    const total = slices.reduce((sum, s) => sum + Math.max(1, Number(s.weight) || 1), 0);
    let r = Math.random() * total;
    for (let i = 0; i < slices.length; i++) {
        r -= Math.max(1, Number(slices[i].weight) || 1);
        if (r <= 0) return i;
    }
    return slices.length - 1;
}

const ALLOWED_HOLIDAYS = ['', 'xmas', 'tgiv', 'nye', 'stpat', 'halloween', 'july4', 'patriotic', 'sb', 'worldseries', 'nbafinals', 'stanleycup', 'marchmadness', 'opening'];

function getKvConfig() {
    const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL || '';
    const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN || '';
    return (url && token) ? { url: url.replace(/\/+$/, ''), token } : null;
}

if (!globalThis.__mbGamesRooms) globalThis.__mbGamesRooms = new Map();

function sanitizeRoom(raw) { return String(raw || 'MB82').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6) || 'MB82'; }
function sanitizeGame(raw) { const g = String(raw || 'squares').toLowerCase().trim(); return ALLOWED_GAMES.includes(g) ? g : 'squares'; }
function sanitizeName(raw) { return String(raw || '').replace(/[^\w\s\-'&.!]/g, '').replace(/\s+/g, ' ').trim().slice(0, 14) || 'PLAYER'; }
function sanitizePid(raw) { return String(raw || '').replace(/[^a-zA-Z0-9_\-]/g, '').slice(0, 48); }
function sanitizeAva(raw) { const s = String(raw || '').trim(); return ALLOWED_AVATARS.includes(s) ? s : '🏈'; }
function sanitizeHol(raw) { const s = String(raw || '').toLowerCase().trim(); return s === 'finalfour' ? 'marchmadness' : (ALLOWED_HOLIDAYS.includes(s) ? s : ''); }

function shuffleDigits() {
    const a = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
    for (let i = a.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
}

function defaultSquaresState() {
    return {
        gameId: '', league: '', statusText: '', periodLabel: '', isLive: false, isFinal: false,
        awayLabel: 'AWAY', homeLabel: 'HOME', awayName: '', homeName: '',
        awayLogo: '', homeLogo: '', awayColor: '#1e3a8a', homeColor: '#7f1d1d',
        awayScore: 0, homeScore: 0,
        locked: false, cols: null, rows: null,
        maxPerPlayer: 0, // 0 = unlimited
        prizes: { Q1: '', HALF: '', Q3: '', FINAL: '' },
        cells: {}, // "r,c" -> { pid, name, avatar }
        winners: [], // [{ label, awayScore, homeScore, awayDigit, homeDigit, r, c, name, avatar, prize, at }]
        lastEventAt: 0
    };
}
function normalizeSquares(sq) {
    const base = defaultSquaresState();
    const out = { ...base, ...(sq || {}) };
    if (!out.prizes || typeof out.prizes !== 'object') out.prizes = { ...base.prizes };
    else out.prizes = { ...base.prizes, ...out.prizes };
    if (!out.cells || typeof out.cells !== 'object') out.cells = {};
    if (!Array.isArray(out.winners)) out.winners = [];
    out.maxPerPlayer = Math.max(0, Math.min(100, Math.floor(Number(out.maxPerPlayer || 0))));
    return out;
}
function defaultSurvivorState() {
    return {
        round: 1,
        maxLives: 2, // 2 = Bar Mode (❤️❤️), 1 = Sudden Death
        locked: false,
        revealed: false,
        matchups: SURVIVOR_MATCHUPS.map((m) => ({ ...m })),
        picks: {},        // pid -> teamAbbr
        livesMap: {},     // pid -> remaining lives (defaults to maxLives)
        eliminated: [],   // [pid]
        fallen: [],       // [{ name, avatar, team, round, reason }]
        resolvedPids: [], // guard against double-resolution in same round
        results: {},      // matchupIdOrKey -> winnerAbbr
        champion: null,   // { name, avatar, score, lives, round }
        wipeout: false,
        roundSummary: null,
        lastEventAt: 0
    };
}
function normalizeSurvivor(sv) {
    const base = defaultSurvivorState();
    const out = { ...base, ...(sv || {}) };
    out.maxLives = Number(out.maxLives) === 1 ? 1 : 2;
    out.round = Math.max(1, Math.floor(Number(out.round) || 1));
    if (!Array.isArray(out.matchups) || !out.matchups.length) out.matchups = base.matchups;
    if (!out.picks || typeof out.picks !== 'object') out.picks = {};
    if (!out.livesMap || typeof out.livesMap !== 'object') out.livesMap = {};
    if (!Array.isArray(out.eliminated)) out.eliminated = [];
    if (!Array.isArray(out.fallen)) out.fallen = [];
    if (!Array.isArray(out.resolvedPids)) out.resolvedPids = [];
    if (!out.results || typeof out.results !== 'object') out.results = {};
    return out;
}
function sanitizePickemGame(raw) {
    if (!raw || typeof raw !== 'object') return null;
    const awayLabel = String(raw.awayLabel || '').trim().toUpperCase().slice(0, 12);
    const homeLabel = String(raw.homeLabel || '').trim().toUpperCase().slice(0, 12);
    if (!awayLabel || !homeLabel) return null;
    const league = String(raw.league || '').trim().toUpperCase().slice(0, 16);
    return {
        gameId: String(raw.gameId || '').trim().slice(0, 64),
        league: league || 'GAME',
        awayLabel,
        homeLabel,
        awayName: String(raw.awayName || awayLabel).trim().slice(0, 48),
        homeName: String(raw.homeName || homeLabel).trim().slice(0, 48),
        awayLogo: /^https?:\/\//i.test(String(raw.awayLogo || '')) ? String(raw.awayLogo).trim().slice(0, 240) : '',
        homeLogo: /^https?:\/\//i.test(String(raw.homeLogo || '')) ? String(raw.homeLogo).trim().slice(0, 240) : '',
        awayColor: /^#[0-9a-f]{3,8}$/i.test(String(raw.awayColor || '')) ? String(raw.awayColor) : '#1d4ed8',
        homeColor: /^#[0-9a-f]{3,8}$/i.test(String(raw.homeColor || '')) ? String(raw.homeColor) : '#dc2626',
        awayScore: Math.max(0, Number(raw.awayScore) || 0),
        homeScore: Math.max(0, Number(raw.homeScore) || 0),
        statusText: String(raw.statusText || '').trim().slice(0, 36),
        isLive: !!raw.isLive,
        isFinal: !!raw.isFinal
    };
}
function defaultPickemState() {
    return {
        idx: 0,
        round: 1,
        catFilter: 'all',
        locked: false,
        revealed: false,
        resolved: false,
        answerIdx: -1,
        isDouble: false,
        timerSec: 25,
        closesAt: Date.now() + 25000,
        recentIds: ['pk1'],
        game: null,
        q: { ...PICKEM_DECK[0] },
        votes: {},       // pid -> idx
        lastWinners: [], // [{ name, avatar, pts, streak }]
        roundSummary: null,
        lastEventAt: 0
    };
}
function normalizePickem(pk) {
    const base = defaultPickemState();
    const out = { ...base, ...(pk || {}) };
    out.round = Math.max(1, Math.floor(Number(out.round) || 1));
    out.catFilter = PICKEM_CATS.some((c) => c.id === out.catFilter) ? out.catFilter : 'all';
    if (!out.q || !Array.isArray(out.q.opts) || out.q.opts.length < 2) out.q = { ...PICKEM_DECK[0] };
    if (!out.votes || typeof out.votes !== 'object') out.votes = {};
    if (!Array.isArray(out.recentIds)) out.recentIds = [];
    if (!Array.isArray(out.lastWinners)) out.lastWinners = [];
    out.game = sanitizePickemGame(out.game);
    out.isDouble = !!out.isDouble;
    out.resolved = !!out.resolved;
    return out;
}
function formatPickemQuestion(q, game) {
    if (!q || !game || !game.awayLabel || !game.homeLabel) return q;
    const away = String(game.awayLabel).toUpperCase();
    const home = String(game.homeLabel).toUpperCase();
    const swap = (txt) => String(txt || '')
        .replace(/\bAway Team\b/g, away)
        .replace(/\bHome Team\b/g, home)
        .replace(/\bAway\b(?!\s+(?:Game|Jersey|Crowd)\b)/g, away)
        .replace(/\bHome\b(?!\s+(?:Run|Runs|Plate|Game|Crowd|Field|Ice|Stand)\b)/g, home);
    return { ...q, q: swap(q.q), opts: Array.isArray(q.opts) ? q.opts.map(swap) : q.opts };
}
function pickNextPickemProp(cur) {
    const cat = cur.catFilter || 'all';
    const pool = cat === 'all' ? PICKEM_DECK : PICKEM_DECK.filter((p) => p.sport === cat);
    const list = pool.length ? pool : PICKEM_DECK;
    const recent = new Set((cur.recentIds || []).slice(-30));
    let avail = list.filter((p) => !recent.has(p.id) && p.id !== cur.q?.id);
    if (!avail.length) avail = list.filter((p) => p.id !== cur.q?.id);
    if (!avail.length) avail = list;
    return avail[Math.floor(Math.random() * avail.length)];
}
function defaultOuState() {
    return {
        idx: 0,
        round: 1,
        catFilter: 'all',
        locked: false,
        revealed: false,
        resolved: false,
        outcome: '',
        actualValue: null,
        isDouble: false,
        timerSec: 25,
        closesAt: Date.now() + 25000,
        recentIds: ['ou1'],
        game: null,
        autoGrade: false,
        autoKind: '',
        book: '',
        item: { ...OU_DECK[0] },
        votes: {},
        lastWinners: [],
        roundSummary: null,
        lastEventAt: 0
    };
}
function normalizeOu(ou) {
    const base = defaultOuState();
    const out = { ...base, ...(ou || {}) };
    out.round = Math.max(1, Math.floor(Number(out.round) || 1));
    out.catFilter = OU_CATS.some((c) => c.id === out.catFilter) ? out.catFilter : 'all';
    if (!out.item || typeof out.item !== 'object') out.item = { ...OU_DECK[0] };
    if (!out.votes || typeof out.votes !== 'object') out.votes = {};
    if (!Array.isArray(out.recentIds)) out.recentIds = [];
    if (!Array.isArray(out.lastWinners)) out.lastWinners = [];
    out.game = sanitizePickemGame(out.game);
    out.isDouble = !!out.isDouble;
    out.resolved = !!out.resolved;
    out.autoGrade = !!out.autoGrade;
    out.autoKind = out.autoKind === 'total' || out.autoKind === 'spread' ? out.autoKind : '';
    out.book = String(out.book || '').slice(0, 32);
    return out;
}
function pickNextOuLine(cur) {
    const cat = cur.catFilter || 'all';
    const pool = cat === 'all' ? OU_DECK : OU_DECK.filter((p) => p.sport === cat);
    const list = pool.length ? pool : OU_DECK;
    const recent = new Set((cur.recentIds || []).slice(-20));
    let avail = list.filter((p) => !recent.has(p.id) && p.id !== cur.item?.id);
    if (!avail.length) avail = list.filter((p) => p.id !== cur.item?.id);
    if (!avail.length) avail = list;
    return avail[Math.floor(Math.random() * avail.length)];
}
function defaultHilowState() {
    return {
        idx: 0,
        round: 1,
        catFilter: 'all',
        locked: false,
        revealed: false,
        resolved: false,
        isDouble: false,
        timerSec: 15,
        closesAt: Date.now() + 15000,
        recentIds: [HILOW_DECK[0].id],
        card: { ...HILOW_DECK[0] },
        votes: {},
        eliminated: [],
        lastWinners: [],
        roundSummary: null,
        lastEventAt: 0
    };
}
function normalizeHilow(hl) {
    const base = defaultHilowState();
    const out = { ...base, ...(hl || {}) };
    out.round = Math.max(1, Math.floor(Number(out.round) || 1));
    out.catFilter = HILOW_CATS.some((c) => c.id === out.catFilter) ? out.catFilter : 'all';
    if (!out.card || typeof out.card !== 'object' || !out.card.left || !out.card.right) out.card = { ...HILOW_DECK[0] };
    if (!out.votes || typeof out.votes !== 'object') out.votes = {};
    if (!Array.isArray(out.eliminated)) out.eliminated = [];
    if (!Array.isArray(out.recentIds)) out.recentIds = [];
    if (!Array.isArray(out.lastWinners)) out.lastWinners = [];
    out.isDouble = !!out.isDouble;
    out.resolved = !!out.resolved;
    out.timerSec = Math.max(10, Math.min(60, Number(out.timerSec) || 15));
    return out;
}
function pickNextHilowCard(cur) {
    const cat = cur.catFilter || 'all';
    const pool = cat === 'all' ? HILOW_DECK : HILOW_DECK.filter((p) => p.sport === cat);
    const list = pool.length ? pool : HILOW_DECK;
    const recent = new Set((cur.recentIds || []).slice(-24));
    let avail = list.filter((p) => !recent.has(p.id) && p.id !== cur.card?.id);
    if (!avail.length) avail = list.filter((p) => p.id !== cur.card?.id);
    if (!avail.length) avail = list;
    return avail[Math.floor(Math.random() * avail.length)];
}
const KENO_PAYTABLE = {
    1: { 1: 120 },
    2: { 1: 30, 2: 200 },
    3: { 2: 60, 3: 320 },
    4: { 2: 40, 3: 150, 4: 450 },
    5: { 3: 75, 4: 250, 5: 650 },
    6: { 3: 50, 4: 150, 5: 425, 6: 900 },
    7: { 3: 40, 4: 100, 5: 275, 6: 650, 7: 1200 },
    8: { 4: 75, 5: 200, 6: 475, 7: 950, 8: 1500 },
    9: { 4: 60, 5: 150, 6: 350, 7: 750, 8: 1300, 9: 2000 },
    10: { 5: 100, 6: 250, 7: 550, 8: 1100, 9: 1800, 10: 2500 }
};
function calcKenoPayout(spots, hits, hitBullsEye) {
    const s = Math.max(0, Math.min(10, Math.floor(Number(spots) || 0)));
    const h = Math.max(0, Math.min(s, Math.floor(Number(hits) || 0)));
    if (!s || !h) return 0;
    const base = (KENO_PAYTABLE[s] && KENO_PAYTABLE[s][h]) ? KENO_PAYTABLE[s][h] : (h >= 2 ? h * 20 : h * 15);
    return hitBullsEye ? base * 2 : base;
}
function defaultKenoState() {
    return {
        round: 1,
        phase: 'picking',
        drawn: [],
        picks: {},
        bullsEye: null,
        bonusMode: true,
        scored: false,
        history: [],
        roundWinners: [],
        lastEventAt: 0
    };
}
function normalizeKeno(kn) {
    const base = defaultKenoState();
    const out = { ...base, ...(kn || {}) };
    out.round = Math.max(1, Math.floor(Number(out.round) || 1));
    out.phase = ['picking', 'drawing', 'done'].includes(out.phase) ? out.phase : 'picking';
    out.drawn = Array.isArray(out.drawn) ? Array.from(new Set(out.drawn.map(Number).filter((n) => n >= 1 && n <= 80))).slice(0, 20) : [];
    if (!out.picks || typeof out.picks !== 'object') out.picks = {};
    out.bullsEye = (out.bullsEye >= 1 && out.bullsEye <= 80) ? Number(out.bullsEye) : null;
    out.bonusMode = out.bonusMode !== false;
    out.scored = !!out.scored;
    out.history = Array.isArray(out.history) ? out.history.slice(-10) : [];
    out.roundWinners = Array.isArray(out.roundWinners) ? out.roundWinners : [];
    return out;
}
function computeKenoHotCold(history) {
    const freq = {};
    for (let n = 1; n <= 80; n++) freq[n] = 0;
    (history || []).forEach((arr) => {
        if (Array.isArray(arr)) arr.forEach((n) => { if (n >= 1 && n <= 80) freq[n] = (freq[n] || 0) + 1; });
    });
    const entries = Object.entries(freq).map(([n, c]) => ({ n: Number(n), c }));
    const hot = entries.slice().sort((a, b) => b.c - a.c || a.n - b.n).filter((e) => e.c > 0).slice(0, 5).map((e) => e.n);
    const cold = entries.slice().sort((a, b) => a.c - b.c || a.n - b.n).slice(0, 5).map((e) => e.n);
    return { hotNums: hot, coldNums: (history && history.length) ? cold : [] };
}
function emptyRoom(code) {
    return {
        room: code,
        updatedAt: Date.now(),
        activeGame: 'squares',
        enabledGames: ['trivia', 'bingo', ...ALLOWED_GAMES],
        holidayTheme: '',
        round: 1,
        players: {},
        // Per-game live state
        squares: defaultSquaresState(),
        pickem: defaultPickemState(),
        ou: defaultOuState(),
        survivor: defaultSurvivorState(),
        hilow: defaultHilowState(),
        tune: { idx: 0, genre: 'all', locked: false, revealed: false, hardMode: false, showMode: true, showRound: 1, showComplete: false, roundWinner: null, hotStreaks: [], podium: [], recentIds: [], q: { ...TUNE_DECK[0], mode: 'song', isDouble: false, promptLabel: 'NAME THAT SONG!', opts: [TUNE_DECK[0].title, ...TUNE_DECK[0].decoys], ans: 0, previewUrl: '', artwork: '' }, votes: {}, openedAt: Date.now() },
        keno: defaultKenoState(),
        polls: defaultPollsState(),
        derby: { round: 1, phase: 'betting', trackTheme: 'turf', customNames: [], horses: DERBY_HORSES, bets: {}, order: [], winnerIdx: -1, winners: [], raceStartedAt: 0, raceDurationMs: 8500, raceSeed: 0, scored: false },
        wheel: defaultWheelState()
    };
}

async function kvFetch(cfg, args) {
    const res = await fetch(cfg.url, {
        method: 'POST',
        headers: { 'Authorization': `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
        body: JSON.stringify(args)
    });
    if (!res.ok) throw new Error(`KV HTTP ${res.status}`);
    return res.json();
}

async function loadRoom(code) {
    const cfg = getKvConfig();
    if (cfg) {
        try {
            const j = await kvFetch(cfg, ['GET', `mbgames:${code}`]);
            if (j && typeof j.result === 'string' && j.result) return { state: JSON.parse(j.result), storage: 'redis' };
            return { state: emptyRoom(code), storage: 'redis' };
        } catch (_) {}
    }
    return { state: globalThis.__mbGamesRooms.get(code) || emptyRoom(code), storage: 'memory' };
}

async function saveRoom(code, state) {
    state.updatedAt = Date.now();
    for (const [k, v] of globalThis.__mbGamesRooms.entries()) {
        if (!v || (state.updatedAt - (v.updatedAt || 0)) > ROOM_TTL_SEC * 1000) globalThis.__mbGamesRooms.delete(k);
    }
    globalThis.__mbGamesRooms.set(code, state);
    const cfg = getKvConfig();
    if (cfg) {
        try {
            await kvFetch(cfg, ['SET', `mbgames:${code}`, JSON.stringify(state), 'EX', ROOM_TTL_SEC]);
            return 'redis';
        } catch (_) {}
    }
    return 'memory';
}

function getLeaderboard(state, game) {
    const list = Object.values(state.players || {}).map((p) => ({
        id: p.id, name: p.name, avatar: p.avatar || '🏈',
        score: Number((p.scores && p.scores[game]) || 0),
        streak: Number((p.streaks && p.streaks[game]) || 0),
        wins: Number(p.wins || 0),
        joinedAt: p.joinedAt || 0
    }));
    list.sort((a, b) => b.score - a.score || b.streak - a.streak || b.wins - a.wins || a.joinedAt - b.joinedAt);
    return list;
}

function buildPublicPayload(state, storage, pid, gameParam, includeHostPlayers = false) {
    const g = gameParam ? sanitizeGame(gameParam) : state.activeGame;
    const lbFull = getLeaderboard(state, g);
    let me = null;
    if (pid && state.players && state.players[pid]) {
        const p = state.players[pid];
        const mySq = Object.entries(state.squares.cells || {}).filter(([, v]) => v.pid === pid).map(([k]) => k);
        me = {
            name: p.name, avatar: p.avatar || '🏈', wins: p.wins || 0,
            score: Number((p.scores && p.scores[g]) || 0),
            streak: Number((p.streaks && p.streaks[g]) || 0),
            usedTeams: Array.isArray(p.usedTeams) ? p.usedTeams : [],
            eliminated: (g === 'survivor' && (state.survivor.eliminated || []).includes(pid)) || (g === 'hilow' && (state.hilow.eliminated || []).includes(pid)),
            lives: (() => { const sv = normalizeSurvivor(state.survivor); return sv.eliminated.includes(pid) ? 0 : (Number.isFinite(Number(sv.livesMap[pid])) ? Number(sv.livesMap[pid]) : sv.maxLives); })(),
            maxLives: normalizeSurvivor(state.survivor).maxLives,
            mySquares: mySq,
            myPickem: state.pickem.votes[pid] ?? null,
            myOu: state.ou.votes[pid] ?? null,
            mySurvivor: state.survivor.picks[pid] ?? null,
            myHilow: state.hilow.votes[pid] ?? null,
            myTune: state.tune.votes[pid]?.idx ?? null,
            myKeno: state.keno.picks[pid] || [],
            myPoll: state.polls.votes[pid] ?? null,
            myDerby: state.derby.bets[pid] ?? null
        };
    }

    // Strip private player IDs from public payloads
    const pubCells = {};
    Object.entries(state.squares.cells || {}).forEach(([k, v]) => {
        pubCells[k] = { name: v.name, avatar: v.avatar, mine: !!(pid && v.pid === pid) };
    });
    const countVotes = (map, len) => {
        const counts = Array(len).fill(0);
        Object.values(map || {}).forEach((v) => {
            const idx = typeof v === 'object' ? Number(v.idx) : Number(v);
            if (idx >= 0 && idx < len) counts[idx]++;
        });
        return counts;
    };
    const kenoTop = Object.entries(state.keno.picks || {}).map(([k, nums]) => {
        const pl = state.players[k] || { name: 'PLAYER', avatar: '🎯' };
        const ds = new Set(state.keno.drawn || []);
        const hits = (nums || []).filter((n) => ds.has(n)).length;
        return { name: pl.name, avatar: pl.avatar, count: (nums || []).length, hits };
    }).sort((a, b) => b.hits - a.hits).slice(0, 8);

    const hlCard = state.hilow.card || HILOW_DECK[0];
    const tnQ = state.tune.q || TUNE_DECK[0];

    return {
        ok: true,
        room: state.room,
        storage,
        serverNow: Date.now(),
        activeGame: state.activeGame,
        enabledGames: Array.isArray(state.enabledGames) ? state.enabledGames : ['trivia', 'bingo', ...ALLOWED_GAMES],
        holidayTheme: sanitizeHol(state.holidayTheme),
        round: state.round || 1,
        playersCount: lbFull.length,
        leaderboard: lbFull.slice(0, 8).map(({ id, joinedAt, ...rest }) => rest),
        ...(includeHostPlayers ? { hostPlayers: Object.values(state.players || {}).slice(0, MAX_PLAYERS) } : {}),
        me,
        squares: (() => {
            const sq = normalizeSquares(state.squares);
            const liveWinKey = (sq.cols && sq.rows && (sq.isLive || sq.isFinal || (sq.awayScore > 0 || sq.homeScore > 0)))
                ? `${sq.rows.indexOf(Math.max(0, Number(sq.homeScore) || 0) % 10)},${sq.cols.indexOf(Math.max(0, Number(sq.awayScore) || 0) % 10)}`
                : '';
            return {
                gameId: sq.gameId, league: sq.league, statusText: sq.statusText, periodLabel: sq.periodLabel,
                isLive: !!sq.isLive, isFinal: !!sq.isFinal,
                awayLabel: sq.awayLabel, homeLabel: sq.homeLabel, awayName: sq.awayName, homeName: sq.homeName,
                awayLogo: sq.awayLogo, homeLogo: sq.homeLogo, awayColor: sq.awayColor, homeColor: sq.homeColor,
                awayScore: Number(sq.awayScore) || 0, homeScore: Number(sq.homeScore) || 0,
                locked: !!sq.locked, cols: sq.cols, rows: sq.rows,
                maxPerPlayer: sq.maxPerPlayer,
                prizes: sq.prizes,
                liveWinKey,
                lastEventAt: Number(sq.lastEventAt || 0),
                cells: pubCells, winners: sq.winners || [],
                claimedCount: Object.keys(sq.cells || {}).length
            };
        })(),
        pickem: (() => {
            const pk = normalizePickem(state.pickem);
            const optsLen = (pk.q?.opts || []).length;
            const voteAvatars = {};
            if (pk.locked || pk.revealed) {
                Object.entries(pk.votes || {}).forEach(([id, idx]) => {
                    const pl = state.players[id];
                    const k = String(Number(idx));
                    if (!voteAvatars[k]) voteAvatars[k] = [];
                    if (pl && voteAvatars[k].length < 8) voteAvatars[k].push(pl.avatar || '🏈');
                });
            }
            const hotStreaks = Object.values(state.players || {})
                .filter((pl) => Number(pl?.streaks?.pickem || 0) >= 2)
                .sort((a, b) => Number(b.streaks.pickem) - Number(a.streaks.pickem) || Number(b.scores?.pickem || 0) - Number(a.scores?.pickem || 0))
                .slice(0, 6)
                .map((pl) => ({ name: pl.name, avatar: pl.avatar || '🔥', streak: Number(pl.streaks.pickem), score: Number(pl.scores?.pickem || 0) }));
            return {
                idx: pk.idx,
                round: pk.round,
                catFilter: pk.catFilter,
                cats: PICKEM_CATS,
                locked: !!pk.locked,
                revealed: !!pk.revealed,
                resolved: !!pk.resolved,
                answerIdx: pk.revealed ? Number(pk.answerIdx) : -1,
                isDouble: !!pk.isDouble,
                ptsValue: pk.isDouble ? 200 : 100,
                timerSec: Number(pk.timerSec) || 25,
                closesAt: pk.locked || pk.revealed ? 0 : Number(pk.closesAt || 0),
                game: pk.game || null,
                deckSize: PICKEM_DECK.length,
                q: formatPickemQuestion(pk.q, pk.game),
                voteCounts: countVotes(pk.votes, optsLen),
                voteAvatars,
                totalVotes: Object.keys(pk.votes || {}).length,
                lastWinners: pk.lastWinners || [],
                hotStreaks,
                roundSummary: pk.roundSummary || null,
                lastEventAt: Number(pk.lastEventAt || 0)
            };
        })(),
        ou: (() => {
            const ou = normalizeOu(state.ou);
            let overCount = 0;
            let underCount = 0;
            const overAvatars = [];
            const underAvatars = [];
            const showAvas = !!(ou.locked || ou.revealed);
            Object.entries(ou.votes || {}).forEach(([id, pick]) => {
                const pl = state.players[id];
                if (pick === 'over') {
                    overCount++;
                    if (showAvas && pl && overAvatars.length < 8) overAvatars.push(pl.avatar || '▲');
                } else if (pick === 'under') {
                    underCount++;
                    if (showAvas && pl && underAvatars.length < 8) underAvatars.push(pl.avatar || '▼');
                }
            });
            const hotStreaks = Object.values(state.players || {})
                .filter((pl) => Number(pl?.streaks?.ou || 0) >= 2)
                .sort((a, b) => Number(b.streaks.ou) - Number(a.streaks.ou) || Number(b.scores?.ou || 0) - Number(a.scores?.ou || 0))
                .slice(0, 6)
                .map((pl) => ({ name: pl.name, avatar: pl.avatar || '🔥', streak: Number(pl.streaks.ou), score: Number(pl.scores?.ou || 0) }));
            return {
                idx: ou.idx,
                round: ou.round,
                catFilter: ou.catFilter,
                cats: OU_CATS,
                locked: !!ou.locked,
                revealed: !!ou.revealed,
                resolved: !!ou.resolved,
                outcome: ou.revealed ? (ou.outcome || '') : '',
                actualValue: ou.revealed && ou.actualValue !== null && ou.actualValue !== undefined ? Number(ou.actualValue) : null,
                isDouble: !!ou.isDouble,
                ptsValue: ou.isDouble ? 200 : 100,
                timerSec: Number(ou.timerSec) || 25,
                closesAt: ou.locked || ou.revealed ? 0 : Number(ou.closesAt || 0),
                game: ou.game || null,
                autoGrade: !!ou.autoGrade,
                autoKind: ou.autoKind || '',
                book: ou.book || '',
                deckSize: OU_DECK.length,
                item: ou.item,
                overCount,
                underCount,
                totalVotes: Object.keys(ou.votes || {}).length,
                overAvatars,
                underAvatars,
                hotStreaks,
                lastWinners: ou.lastWinners || [],
                roundSummary: ou.roundSummary || null,
                lastEventAt: Number(ou.lastEventAt || 0)
            };
        })(),
        survivor: (() => {
            const sv = normalizeSurvivor(state.survivor);
            const pickCounts = {};
            const pickAvatars = {};
            Object.entries(sv.picks || {}).forEach(([id, tm]) => {
                const k = String(tm || '').toUpperCase();
                if (!k) return;
                pickCounts[k] = (pickCounts[k] || 0) + 1;
                if (sv.locked || sv.revealed) {
                    const pl = state.players[id];
                    if (pl) {
                        if (!pickAvatars[k]) pickAvatars[k] = [];
                        if (pickAvatars[k].length < 8) pickAvatars[k].push({ avatar: pl.avatar || '🏈', name: String(pl.name || '').slice(0, 10) });
                    }
                }
            });
            let sweatGameId = '';
            let maxSweat = 0;
            (sv.matchups || []).forEach((m) => {
                const tot = (pickCounts[String(m.away || '').toUpperCase()] || 0) + (pickCounts[String(m.home || '').toUpperCase()] || 0);
                if (tot > maxSweat) { maxSweat = tot; sweatGameId = m.id; }
            });
            const totalPlayers = lbFull.length;
            const aliveCount = Math.max(0, totalPlayers - sv.eliminated.length);
            const fallen = sv.fallen.length
                ? sv.fallen.slice(-16).reverse()
                : sv.eliminated.slice(-16).map((id) => ({ name: state.players[id]?.name || 'OUT', avatar: state.players[id]?.avatar || '💀', team: '', round: sv.round }));
            return {
                round: sv.round,
                maxLives: sv.maxLives,
                locked: !!sv.locked,
                revealed: !!sv.revealed,
                matchups: sv.matchups,
                results: sv.results,
                pickCounts,
                pickAvatars,
                totalPicks: Object.keys(sv.picks || {}).length,
                sweatGameId,
                totalPlayers,
                aliveCount,
                fallen,
                eliminatedNames: fallen.map((f) => f.name),
                champion: sv.champion || null,
                wipeout: !!sv.wipeout,
                roundSummary: sv.roundSummary || null,
                lastEventAt: Number(sv.lastEventAt || 0)
            };
        })(),
        hilow: (() => {
            const hl = normalizeHilow(state.hilow);
            const card = hl.card || HILOW_DECK[0];
            let higherCount = 0;
            let lowerCount = 0;
            const higherAvatars = [];
            const lowerAvatars = [];
            const showAvas = !!(hl.locked || hl.revealed);
            Object.entries(hl.votes || {}).forEach(([id, pick]) => {
                const pl = state.players[id];
                if (pick === 'higher') {
                    higherCount++;
                    if (showAvas && pl && higherAvatars.length < 8) higherAvatars.push(pl.avatar || '▲');
                } else if (pick === 'lower') {
                    lowerCount++;
                    if (showAvas && pl && lowerAvatars.length < 8) lowerAvatars.push(pl.avatar || '▼');
                }
            });
            const hotStreaks = Object.values(state.players || {})
                .filter((pl) => Number(pl?.streaks?.hilow || 0) >= 2)
                .sort((a, b) => Number(b.streaks.hilow) - Number(a.streaks.hilow) || Number(b.scores?.hilow || 0) - Number(a.scores?.hilow || 0))
                .slice(0, 6)
                .map((pl) => ({ name: pl.name, avatar: pl.avatar || '🔥', streak: Number(pl.streaks.hilow), score: Number(pl.scores?.hilow || 0) }));
            const lv = Number(card.left?.val);
            const rv = Number(card.right?.val);
            const correct = hl.revealed ? (rv > lv ? 'higher' : (rv < lv ? 'lower' : 'tie')) : '';
            const diff = hl.revealed && Number.isFinite(lv) && Number.isFinite(rv) ? +(rv - lv).toFixed(1) : null;
            return {
                idx: hl.idx,
                round: hl.round,
                catFilter: hl.catFilter,
                cats: HILOW_CATS,
                locked: !!hl.locked,
                revealed: !!hl.revealed,
                resolved: !!hl.resolved,
                isDouble: !!hl.isDouble,
                ptsValue: hl.isDouble ? 200 : 100,
                timerSec: hl.timerSec,
                closesAt: hl.locked || hl.revealed ? 0 : Number(hl.closesAt || 0),
                deckSize: HILOW_DECK.length,
                cat: card.cat || 'HIGHER / LOWER',
                unit: card.unit || '',
                correct,
                diff,
                fact: hl.revealed ? (card.fact || '') : '',
                left: { name: card.left.name, sub: card.left.sub, val: card.left.val, badge: card.left.badge || '', color: card.left.color || '#1d4ed8' },
                right: { name: card.right.name, sub: card.right.sub, val: hl.revealed ? card.right.val : null, badge: card.right.badge || '', color: card.right.color || '#dc2626' },
                higherCount,
                lowerCount,
                totalVotes: Object.keys(hl.votes || {}).length,
                higherAvatars,
                lowerAvatars,
                hotStreaks,
                lastWinners: hl.lastWinners || [],
                roundSummary: hl.roundSummary || null,
                aliveCount: Math.max(0, lbFull.length - (hl.eliminated || []).length),
                lastEventAt: Number(hl.lastEventAt || 0)
            };
        })(),
        tune: {
            idx: state.tune.idx, genre: state.tune.genre || 'all', genres: TUNE_GENRES,
            locked: state.tune.locked, revealed: state.tune.revealed,
            hardMode: Boolean(state.tune.hardMode),
            showMode: state.tune.showMode !== false,
            showRound: Number(state.tune.showRound || 1),
            showComplete: Boolean(state.tune.showComplete),
            openedAt: Number(state.tune.openedAt || 0),
            mode: tnQ.mode || 'song',
            isDouble: Boolean(tnQ.isDouble),
            promptLabel: tnQ.promptLabel || 'NAME THAT SONG!',
            cat: tnQ.cat,
            clue: (state.tune.hardMode && !state.tune.revealed) ? '' : (tnQ.clue || ''),
            opts: tnQ.opts, notes: tnQ.notes, tempo: tnQ.tempo,
            previewUrl: tnQ.previewUrl || '',
            artwork: state.tune.revealed ? (tnQ.artwork || '') : '',
            artist: state.tune.revealed ? (tnQ.artist || '') : '',
            title: state.tune.revealed ? (tnQ.title || '') : '',
            album: state.tune.revealed ? (tnQ.album || '') : '',
            year: state.tune.revealed ? (tnQ.year || '') : '',
            fact: state.tune.revealed ? (tnQ.fact || '') : '',
            ans: state.tune.revealed ? tnQ.ans : -1,
            roundWinner: state.tune.revealed ? (state.tune.roundWinner || null) : null,
            hotStreaks: state.tune.revealed ? (state.tune.hotStreaks || []) : [],
            podium: state.tune.showComplete ? (state.tune.podium || []) : [],
            voteCounts: countVotes(state.tune.votes, (tnQ.opts || []).length),
            totalVotes: Object.keys(state.tune.votes || {}).length
        },
        keno: (() => {
            const kn = normalizeKeno(state.keno);
            const ds = new Set(kn.drawn || []);
            const pickCounts = {};
            const liveTop = [];
            Object.entries(kn.picks || {}).forEach(([id, nums]) => {
                const arr = Array.isArray(nums) ? nums : [];
                arr.forEach((n) => { pickCounts[n] = (pickCounts[n] || 0) + 1; });
                const pl = state.players[id] || { name: 'PLAYER', avatar: '🎯' };
                const hits = arr.filter((n) => ds.has(n)).length;
                const hitBullsEye = !!(kn.bonusMode && kn.bullsEye && arr.includes(kn.bullsEye) && ds.has(kn.bullsEye));
                const payout = kn.phase === 'done' ? calcKenoPayout(arr.length, hits, hitBullsEye) : 0;
                liveTop.push({ name: pl.name, avatar: pl.avatar || '🎯', count: arr.length, hits, hitBullsEye, payout });
            });
            liveTop.sort((a, b) => b.hits - a.hits || b.payout - a.payout || a.count - b.count);
            const { hotNums, coldNums } = computeKenoHotCold(kn.history);
            return {
                round: kn.round,
                phase: kn.phase,
                drawn: kn.drawn,
                bullsEye: kn.bonusMode ? kn.bullsEye : null,
                bonusMode: kn.bonusMode,
                playersPicked: Object.keys(kn.picks || {}).length,
                pickCounts,
                hotNums,
                coldNums,
                top: liveTop.slice(0, 8),
                roundWinners: kn.roundWinners || [],
                paytable: KENO_PAYTABLE,
                lastEventAt: Number(kn.lastEventAt || 0)
            };
        })(),
        polls: (() => {
            const pl = normalizePolls(state.polls);
            const optCount = (pl.q?.opts || []).length;
            const voteCounts = countVotes(pl.votes, optCount);
            const voterAvatars = Array.from({ length: optCount }, () => []);
            Object.entries(pl.votes || {}).forEach(([id, vIdx]) => {
                const n = Number(vIdx);
                if (n >= 0 && n < optCount && voterAvatars[n].length < 6) {
                    const user = state.players && state.players[id];
                    voterAvatars[n].push((user && user.avatar) || '📊');
                }
            });
            const totalVotes = Object.keys(pl.votes || {}).length;
            const maxVotes = Math.max(0, ...voteCounts);
            const leaderIndices = maxVotes > 0 ? voteCounts.map((c, i) => (c === maxVotes ? i : -1)).filter((i) => i >= 0) : [];
            return {
                round: pl.round,
                idx: pl.idx,
                catFilter: pl.catFilter,
                cats: POLL_CATS,
                closed: pl.closed,
                scored: pl.scored,
                q: pl.q,
                voteCounts,
                voterAvatars,
                totalVotes,
                leaderIndices,
                winnerIndices: pl.closed ? leaderIndices : [],
                lastWinners: pl.lastWinners || [],
                lastEventAt: Number(pl.lastEventAt || 0)
            };
        })(),
        derby: {
            round: state.derby.round, phase: state.derby.phase,
            trackTheme: sanitizeTrackTheme(state.derby.trackTheme),
            customNames: sanitizeCustomHorses(state.derby.customNames),
            horses: DERBY_HORSES.map((slot, i) => {
                const cur = Array.isArray(state.derby.horses) ? state.derby.horses[i] : null;
                const odds = (cur && cur.odds) ? cur.odds : slot.odds;
                return { ...slot, name: (cur && cur.name) ? cur.name : slot.name, odds, payouts: calcDerbyPayouts(odds) };
            }),
            order: (state.derby.phase === 'finished' || includeHostPlayers) ? (state.derby.order || []) : [],
            winnerIdx: state.derby.phase === 'finished' ? state.derby.winnerIdx : -1,
            winners: state.derby.phase === 'finished' ? (state.derby.winners || []) : [],
            raceStartedAt: state.derby.raceStartedAt || 0,
            raceDurationMs: state.derby.raceDurationMs || 8500,
            raceSeed: (state.derby.phase === 'finished' || includeHostPlayers) ? (state.derby.raceSeed || 0) : 0,
            betCounts: countVotes(state.derby.bets, DERBY_HORSES.length),
            totalBets: Object.keys(state.derby.bets || {}).length
        },
        wheel: (() => {
            const wh = normalizeWheel(state.wheel);
            return {
                preset: wh.preset,
                presetName: WHEEL_PRESETS[wh.preset]?.name || 'Custom Wheel',
                presets: Object.entries(WHEEL_PRESETS).map(([id, p]) => ({ id, name: p.name })),
                slices: wh.slices,
                lastIdx: wh.lastIdx,
                spins: wh.spins,
                targetAngle: wh.targetAngle,
                spinStartedAt: wh.spinStartedAt,
                spinDurationMs: wh.spinDurationMs,
                removeOnWin: wh.removeOnWin,
                winnerPlayer: wh.winnerPlayer || null,
                claimCode: wh.claimCode || '',
                history: wh.history.slice(0, 10)
            };
        })()
    };
}

function bumpScore(state, pid, game, pts, resetStreak = false) {
    const p = state.players && state.players[pid];
    if (!p) return;
    if (!p.scores) p.scores = {};
    if (!p.streaks) p.streaks = {};
    if (resetStreak) {
        p.streaks[game] = 0;
    } else {
        p.scores[game] = Number(p.scores[game] || 0) + pts;
        p.streaks[game] = Number(p.streaks[game] || 0) + 1;
    }
}

async function readBody(req) {
    if (req.body && typeof req.body === 'object') return req.body;
    if (typeof req.body === 'string' && req.body.trim()) { try { return JSON.parse(req.body); } catch { return {}; } }
    return new Promise((resolve) => {
        let d = '';
        req.on('data', (c) => { d += c; if (d.length > 65536) { req.destroy(); resolve({}); } });
        req.on('end', () => { try { resolve(d ? JSON.parse(d) : {}); } catch { resolve({}); } });
        req.on('error', () => resolve({}));
    });
}

function finalizeDerbyIfDue(state, force = false) {
    const dr = state && state.derby;
    if (!dr || dr.phase !== 'racing') return false;
    const dur = Number(dr.raceDurationMs) || 8500;
    const start = Number(dr.raceStartedAt) || 0;
    if (!force && start > 0 && Date.now() < start + dur) return false;
    const ord = Array.isArray(dr.order) && dr.order.length ? dr.order : Array.from({ length: DERBY_HORSES.length }, (_, i) => i);
    dr.order = ord;
    dr.phase = 'finished';
    dr.winnerIdx = ord[0];
    if (!dr.scored) {
        const winList = [];
        Object.entries(dr.bets || {}).forEach(([k, h]) => {
            const hIdx = Number(h);
            const rk = ord.indexOf(hIdx);
            const horse = (dr.horses && dr.horses[hIdx]) || DERBY_HORSES[hIdx] || { num: hIdx + 1, name: `HORSE #${hIdx + 1}`, odds: '4-1' };
            const pay = calcDerbyPayouts(horse.odds);
            let pts = 0;
            if (rk === 0) pts = pay.win;
            else if (rk === 1) pts = pay.place;
            else if (rk === 2) pts = pay.show;
            bumpScore(state, k, 'derby', pts, pts === 0);
            if (pts > 0 && state.players && state.players[k]) {
                winList.push({
                    name: state.players[k].name,
                    avatar: state.players[k].avatar || '🏇',
                    rank: rk + 1,
                    horseNum: horse.num || hIdx + 1,
                    horseName: horse.name || '',
                    pts
                });
            }
        });
        winList.sort((a, b) => a.rank - b.rank || b.pts - a.pts);
        dr.winners = winList.slice(0, 8);
        dr.scored = true;
    }
    return true;
}

module.exports = async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (req.method === 'OPTIONS') { res.status(204).end(); return; }

    try {
        if (req.method === 'GET') {
            const room = sanitizeRoom(req.query && req.query.room);
            const pid = sanitizePid(req.query && req.query.playerId);
            const game = req.query && req.query.game ? sanitizeGame(req.query.game) : '';
            const { state, storage: initStorage } = await loadRoom(room);
            const storage = finalizeDerbyIfDue(state) ? await saveRoom(room, state) : initStorage;
            res.status(200).json(buildPublicPayload(state, storage, pid, game));
            return;
        }

        if (req.method === 'POST') {
            const body = await readBody(req);
            const action = String(body.action || '').toLowerCase();
            const room = sanitizeRoom(body.room);
            const { state } = await loadRoom(room);
            finalizeDerbyIfDue(state);

            if (Object.keys(state.players || {}).length === 0 && Array.isArray(body.knownPlayers) && body.knownPlayers.length) {
                body.knownPlayers.slice(0, MAX_PLAYERS).forEach((kp) => {
                    const id = sanitizePid(kp && kp.id);
                    if (id) state.players[id] = { id, name: sanitizeName(kp.name), avatar: sanitizeAva(kp.avatar), scores: kp.scores || {}, streaks: kp.streaks || {}, wins: Number(kp.wins || 0), usedTeams: kp.usedTeams || [], joinedAt: kp.joinedAt || Date.now() };
                });
            }

            if (action === 'host_sync') {
                if (body.activeGame) state.activeGame = sanitizeGame(body.activeGame);
                if (state.activeGame === 'tune' && state.tune && state.tune.q && !state.tune.q.previewUrl) {
                    const prevRecent = Array.isArray(state.tune.recentIds) ? state.tune.recentIds : [];
                    const roundNum = Math.max(1, Number(state.tune.showRound || 1));
                    const nextQ = await buildTuneQuestion(state.tune.genre || 'all', '', prevRecent, { roundNum });
                    state.tune.q = nextQ;
                    state.tune.recentIds = [...prevRecent.filter((id) => id !== nextQ.id), nextQ.id].slice(-40);
                    state.tune.openedAt = Date.now();
                }
                if (typeof body.hardMode === 'boolean' && state.tune) state.tune.hardMode = body.hardMode;
                if (typeof body.showMode === 'boolean' && state.tune) state.tune.showMode = body.showMode;
                if (typeof body.trackTheme === 'string' && state.derby) state.derby.trackTheme = sanitizeTrackTheme(body.trackTheme);
                if (body.customNames !== undefined && state.derby) state.derby.customNames = sanitizeCustomHorses(body.customNames);
                if (Array.isArray(body.enabledGames)) state.enabledGames = body.enabledGames.map((x) => String(x || '').toLowerCase()).slice(0, 16);
                if (typeof body.holidayTheme === 'string') state.holidayTheme = sanitizeHol(body.holidayTheme);
                if (body.awayLabel) state.squares.awayLabel = String(body.awayLabel).slice(0, 10).toUpperCase();
                if (body.homeLabel) state.squares.homeLabel = String(body.homeLabel).slice(0, 10).toUpperCase();
                if (Number.isFinite(Number(body.awayScore))) state.squares.awayScore = Number(body.awayScore);
                if (Number.isFinite(Number(body.homeScore))) state.squares.homeScore = Number(body.homeScore);
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', '', true));
                return;
            }

            if (action === 'join') {
                const pid = sanitizePid(body.playerId);
                if (!pid) { res.status(400).json({ ok: false, error: 'Missing playerId' }); return; }
                const name = sanitizeName(body.name);
                const avatar = sanitizeAva(body.avatar);
                if (!state.players[pid]) {
                    if (Object.keys(state.players).length >= MAX_PLAYERS) { res.status(400).json({ ok: false, error: 'Room is full' }); return; }
                    state.players[pid] = { id: pid, name, avatar, scores: {}, streaks: {}, wins: 0, usedTeams: [], joinedAt: Date.now() };
                } else {
                    state.players[pid].name = name;
                    state.players[pid].avatar = avatar;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, body.game));
                return;
            }

            const pid = sanitizePid(body.playerId);

            // ---- SQUARES ----
            if (action === 'sq_claim') {
                state.squares = normalizeSquares(state.squares);
                const p = state.players[pid];
                if (!p) { res.status(400).json({ ok: false, error: 'Join first' }); return; }
                if (state.squares.locked) { res.status(200).json({ ...buildPublicPayload(state, 'memory', pid, 'squares'), ok: false, error: 'Board is locked!' }); return; }
                const r = Number(body.r), c = Number(body.c);
                if (r < 0 || r > 9 || c < 0 || c > 9) { res.status(400).json({ ok: false, error: 'Invalid square' }); return; }
                const key = `${r},${c}`;
                const cur = state.squares.cells[key];
                if (cur && cur.pid === pid) delete state.squares.cells[key];
                else if (cur) { res.status(200).json({ ...buildPublicPayload(state, 'memory', pid, 'squares'), ok: false, error: 'Square already claimed!' }); return; }
                else {
                    const cap = Number(state.squares.maxPerPlayer || 0);
                    if (cap > 0) {
                        const mine = Object.values(state.squares.cells).filter((v) => v.pid === pid).length;
                        if (mine >= cap) { res.status(200).json({ ...buildPublicPayload(state, 'memory', pid, 'squares'), ok: false, error: `Max ${cap} squares per player` }); return; }
                    }
                    state.squares.cells[key] = { pid, name: p.name, avatar: p.avatar };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'squares'));
                return;
            }
            if (action === 'sq_set_game') {
                const prev = normalizeSquares(state.squares);
                const fresh = body.reset ? defaultSquaresState() : prev;
                const cleanUrl = (u) => /^https?:\/\//i.test(String(u || '')) ? String(u).slice(0, 300) : '';
                const cleanCol = (c, fb) => /^#[0-9a-f]{3,8}$/i.test(String(c || '').trim()) ? String(c).trim() : fb;
                state.squares = {
                    ...fresh,
                    gameId: String(body.gameId || '').slice(0, 40),
                    league: String(body.league || '').toUpperCase().slice(0, 14),
                    statusText: String(body.statusText || '').slice(0, 36),
                    periodLabel: String(body.periodLabel || '').slice(0, 16),
                    isLive: !!body.isLive,
                    isFinal: !!body.isFinal,
                    awayLabel: String(body.awayLabel || 'AWAY').toUpperCase().slice(0, 10),
                    homeLabel: String(body.homeLabel || 'HOME').toUpperCase().slice(0, 10),
                    awayName: String(body.awayName || '').slice(0, 28),
                    homeName: String(body.homeName || '').slice(0, 28),
                    awayLogo: cleanUrl(body.awayLogo),
                    homeLogo: cleanUrl(body.homeLogo),
                    awayColor: cleanCol(body.awayColor, '#1e3a8a'),
                    homeColor: cleanCol(body.homeColor, '#7f1d1d'),
                    awayScore: Math.max(0, Math.round(Number(body.awayScore) || 0)),
                    homeScore: Math.max(0, Math.round(Number(body.homeScore) || 0)),
                    prizes: prev.prizes,
                    maxPerPlayer: prev.maxPerPlayer,
                    winners: body.reset ? [] : prev.winners
                };
                if (body.reset) { state.squares.cells = {}; state.squares.locked = false; state.squares.cols = null; state.squares.rows = null; }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }
            if (action === 'sq_set_prizes') {
                const sq = normalizeSquares(state.squares);
                const pr = body.prizes || {};
                sq.prizes = {
                    Q1: String(pr.Q1 ?? sq.prizes.Q1 ?? '').trim().slice(0, 28),
                    HALF: String(pr.HALF ?? pr.Q2 ?? sq.prizes.HALF ?? '').trim().slice(0, 28),
                    Q3: String(pr.Q3 ?? sq.prizes.Q3 ?? '').trim().slice(0, 28),
                    FINAL: String(pr.FINAL ?? sq.prizes.FINAL ?? '').trim().slice(0, 28)
                };
                if (body.maxPerPlayer !== undefined) {
                    sq.maxPerPlayer = Math.max(0, Math.min(100, Math.floor(Number(body.maxPerPlayer) || 0)));
                }
                state.squares = sq;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }
            if (action === 'sq_lock') {
                state.squares = normalizeSquares(state.squares);
                state.squares.locked = true;
                if (!state.squares.cols) state.squares.cols = shuffleDigits();
                if (!state.squares.rows) state.squares.rows = shuffleDigits();
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }
            if (action === 'sq_unlock') {
                state.squares = normalizeSquares(state.squares);
                if (!state.squares.winners.length || body.force) {
                    state.squares.locked = false;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }
            if (action === 'sq_score') {
                const sq = normalizeSquares(state.squares);
                if (body.statusText !== undefined) sq.statusText = String(body.statusText || '').slice(0, 36);
                if (body.periodLabel !== undefined) sq.periodLabel = String(body.periodLabel || '').slice(0, 16);
                if (typeof body.isLive === 'boolean') sq.isLive = body.isLive;
                if (typeof body.isFinal === 'boolean') sq.isFinal = body.isFinal;

                const curA = Number.isFinite(Number(body.awayScore)) ? Math.max(0, Math.round(Number(body.awayScore))) : sq.awayScore;
                const curH = Number.isFinite(Number(body.homeScore)) ? Math.max(0, Math.round(Number(body.homeScore))) : sq.homeScore;
                sq.awayScore = curA;
                sq.homeScore = curH;

                const toAward = [];
                if (Array.isArray(body.periods) && body.periods.length) {
                    body.periods.forEach((pd) => {
                        const lb = String(pd?.label || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
                        if (!lb) return;
                        toAward.push({
                            label: lb === 'Q2' ? 'HALF' : lb,
                            awayScore: Math.max(0, Math.round(Number(pd.awayScore) || 0)),
                            homeScore: Math.max(0, Math.round(Number(pd.homeScore) || 0)),
                            force: !!pd.force
                        });
                    });
                } else if (body.label && String(body.label).toUpperCase() !== 'LIVE_ONLY') {
                    const lb = String(body.label).toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
                    toAward.push({ label: lb === 'Q2' ? 'HALF' : lb, awayScore: curA, homeScore: curH, force: !!body.force });
                }

                if (toAward.length && (!sq.cols || !sq.rows)) {
                    sq.cols = shuffleDigits();
                    sq.rows = shuffleDigits();
                    sq.locked = true;
                }
                const newlyWon = [];
                for (const item of toAward) {
                    const existing = sq.winners.find((w) => w.label === item.label);
                    if (existing && !item.force && body.auto) continue; // never double-award on auto polling
                    const ad = item.awayScore % 10;
                    const hd = item.homeScore % 10;
                    const ci = sq.cols.indexOf(ad);
                    const ri = sq.rows.indexOf(hd);
                    const holder = sq.cells[`${ri},${ci}`] || { name: 'OPEN SQUARE', avatar: '⬜' };
                    const prize = sq.prizes[item.label] || '';
                    const entry = {
                        label: item.label, awayScore: item.awayScore, homeScore: item.homeScore,
                        awayDigit: ad, homeDigit: hd, r: ri, c: ci,
                        name: holder.name, avatar: holder.avatar, prize, at: Date.now()
                    };
                    const isNewWinner = !existing;
                    sq.winners = [...sq.winners.filter((w) => w.label !== item.label), entry];
                    if (isNewWinner && holder.pid && state.players[holder.pid]) {
                        const pl = state.players[holder.pid];
                        pl.wins = (pl.wins || 0) + 1;
                        if (!pl.scores) pl.scores = {};
                        const pts = item.label === 'FINAL' ? 500 : 250;
                        pl.scores.squares = Number(pl.scores.squares || 0) + pts;
                        try {
                            const { recordLoyaltyPoints } = require('./loyalty.js');
                            if (typeof recordLoyaltyPoints === 'function') {
                                await recordLoyaltyPoints({ room, name: pl.name, avatar: pl.avatar, game: 'arcade', points: pts, isWin: true });
                            }
                        } catch (_) {}
                    }
                    if (isNewWinner) { sq.lastEventAt = Date.now(); newlyWon.push(entry); }
                }
                state.squares = sq;
                const storage = await saveRoom(room, state);
                res.status(200).json({ ...buildPublicPayload(state, storage, '', 'squares', true), newWinners: newlyWon });
                return;
            }
            if (action === 'sq_reset') {
                const prev = normalizeSquares(state.squares);
                state.squares = {
                    ...defaultSquaresState(),
                    gameId: prev.gameId, league: prev.league,
                    awayLabel: prev.awayLabel, homeLabel: prev.homeLabel,
                    awayName: prev.awayName, homeName: prev.homeName,
                    awayLogo: prev.awayLogo, homeLogo: prev.homeLogo,
                    awayColor: prev.awayColor, homeColor: prev.homeColor,
                    prizes: prev.prizes, maxPerPlayer: prev.maxPerPlayer
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'squares', true));
                return;
            }

            // ---- PICK'EM LIVE ----
            if (action === 'pickem_vote') {
                const pk = normalizePickem(state.pickem);
                const idx = Number(body.idx);
                if (!pk.locked && !pk.revealed && idx >= 0 && idx < (pk.q?.opts || []).length) {
                    pk.votes[pid] = idx;
                }
                state.pickem = pk;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'pickem'));
                return;
            }
            if (action === 'pickem_lock' || action === 'pickem_unlock') {
                const pk = normalizePickem(state.pickem);
                if (action === 'pickem_lock') {
                    pk.locked = true;
                    pk.closesAt = 0;
                } else if (!pk.revealed) {
                    pk.locked = false;
                    pk.closesAt = Date.now() + (Number(pk.timerSec) || 25) * 1000;
                }
                state.pickem = pk;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_toggle_double') {
                const pk = normalizePickem(state.pickem);
                pk.isDouble = !pk.isDouble;
                state.pickem = pk;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_set_cat') {
                const pk = normalizePickem(state.pickem);
                const cat = String(body.cat || 'all').toLowerCase();
                pk.catFilter = PICKEM_CATS.some((c) => c.id === cat) ? cat : 'all';
                const nextProp = pickNextPickemProp(pk);
                const idx = PICKEM_DECK.findIndex((p) => p.id === nextProp.id);
                pk.idx = idx >= 0 ? idx : 0;
                pk.q = { ...nextProp };
                pk.recentIds = [...(pk.recentIds || []).slice(-12), nextProp.id];
                pk.votes = {};
                pk.locked = false;
                pk.revealed = false;
                pk.resolved = false;
                pk.answerIdx = -1;
                pk.lastWinners = [];
                pk.roundSummary = null;
                pk.closesAt = Date.now() + (Number(pk.timerSec) || 25) * 1000;
                state.pickem = pk;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_set_game') {
                const pk = normalizePickem(state.pickem);
                pk.game = body.game ? sanitizePickemGame(body.game) : null;
                if (pk.game && body.matchSport) {
                    const lg = String(pk.game.league || '').toLowerCase();
                    const mapped = lg.includes('ncaaf') || lg.includes('cfb') || lg.includes('college football') ? 'cfb'
                        : lg.includes('ncaam') || lg.includes('ncaab') || lg.includes('cbb') || lg.includes('college') ? 'cbb'
                        : lg.includes('nfl') ? 'nfl'
                        : lg.includes('nba') || lg.includes('wnba') ? 'nba'
                        : lg.includes('mlb') ? 'mlb'
                        : lg.includes('nhl') ? 'nhl'
                        : lg.includes('ufc') || lg.includes('mma') || lg.includes('boxing') ? 'ufc'
                        : lg.includes('mls') || lg.includes('epl') || lg.includes('soccer') || lg.includes('ucl') ? 'soccer' : '';
                    if (mapped && PICKEM_CATS.some((c) => c.id === mapped)) {
                        pk.catFilter = mapped;
                        if (body.autoProp && pk.q?.sport !== mapped) {
                            const nextProp = pickNextPickemProp(pk);
                            const idx = PICKEM_DECK.findIndex((p) => p.id === nextProp.id);
                            pk.idx = idx >= 0 ? idx : 0;
                            pk.q = { ...nextProp };
                            pk.recentIds = [...(pk.recentIds || []).slice(-30), nextProp.id];
                        }
                    }
                }
                state.pickem = pk;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_sync_game') {
                const pk = normalizePickem(state.pickem);
                if (pk.game && body.gameId && String(pk.game.gameId) === String(body.gameId)) {
                    pk.game = {
                        ...pk.game,
                        awayScore: Math.max(0, Number(body.awayScore) || 0),
                        homeScore: Math.max(0, Number(body.homeScore) || 0),
                        statusText: String(body.statusText || pk.game.statusText || '').trim().slice(0, 36),
                        isLive: !!body.isLive,
                        isFinal: !!body.isFinal
                    };
                    state.pickem = pk;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_custom') {
                const pk = normalizePickem(state.pickem);
                const qText = String(body.q || '').trim().slice(0, 140);
                const rawOpts = Array.isArray(body.opts) ? body.opts.map((o) => String(o || '').trim().slice(0, 48)).filter(Boolean).slice(0, 4) : [];
                if (qText && rawOpts.length >= 2) {
                    pk.round = Math.max(1, Number(pk.round || 1)) + 1;
                    pk.q = { id: `custom_${Date.now()}`, sport: 'bar', cat: 'LIVE BAR PROP', q: qText, opts: rawOpts };
                    pk.isDouble = !!body.isDouble;
                    if (Object.prototype.hasOwnProperty.call(body, 'game')) {
                        pk.game = body.game ? sanitizePickemGame(body.game) : null;
                    }
                    pk.votes = {};
                    pk.locked = false;
                    pk.revealed = false;
                    pk.resolved = false;
                    pk.answerIdx = -1;
                    pk.lastWinners = [];
                    pk.roundSummary = null;
                    pk.closesAt = Date.now() + (Number(pk.timerSec) || 25) * 1000;
                    state.pickem = pk;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_resolve') {
                const pk = normalizePickem(state.pickem);
                const opts = pk.q?.opts || [];
                const ans = Number(body.answerIdx);
                if (!Number.isFinite(ans) || ans < 0 || ans >= opts.length) {
                    const storage = await saveRoom(room, state);
                    res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                    return;
                }
                if (pk.resolved && !body.force) {
                    const storage = await saveRoom(room, state);
                    res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                    return;
                }
                const base = pk.isDouble ? 200 : 100;
                const winners = [];
                let misses = 0;
                const loyaltyHits = [];
                Object.entries(pk.votes || {}).forEach(([k, v]) => {
                    const pl = state.players && state.players[k];
                    if (Number(v) === ans) {
                        const nextStreak = Number((pl?.streaks && pl.streaks.pickem) || 0) + 1;
                        const bonus = 25 * Math.min(4, nextStreak);
                        const pts = base + bonus;
                        bumpScore(state, k, 'pickem', pts, false);
                        if (pl) {
                            pl.wins = Number(pl.wins || 0) + 1;
                            winners.push({ name: pl.name, avatar: pl.avatar || '🏈', pts, streak: nextStreak });
                            loyaltyHits.push({ name: pl.name, avatar: pl.avatar || '🏈', pts });
                        }
                    } else {
                        misses++;
                        bumpScore(state, k, 'pickem', 0, true);
                    }
                });
                winners.sort((a, b) => b.pts - a.pts || b.streak - a.streak);
                pk.locked = true;
                pk.revealed = true;
                pk.resolved = true;
                pk.answerIdx = ans;
                pk.closesAt = 0;
                pk.lastWinners = winners.slice(0, 8);
                pk.roundSummary = {
                    answerIdx: ans,
                    answerText: opts[ans] || '',
                    winnersCount: winners.length,
                    missesCount: misses,
                    isDouble: !!pk.isDouble,
                    ptsBase: base,
                    topWinner: winners[0] || null
                };
                pk.lastEventAt = Date.now();
                state.pickem = pk;
                if (loyaltyHits.length) {
                    try {
                        const { recordLoyaltyPoints } = require('./loyalty.js');
                        if (typeof recordLoyaltyPoints === 'function') {
                            for (const w of loyaltyHits.slice(0, 12)) {
                                await recordLoyaltyPoints({ room, name: w.name, avatar: w.avatar, game: 'arcade', points: w.pts, isWin: true });
                            }
                        }
                    } catch { /* non-fatal */ }
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }
            if (action === 'pickem_next') {
                const pk = normalizePickem(state.pickem);
                const nextRound = pk.round + 1;
                const nextProp = pickNextPickemProp(pk);
                const nextIdx = PICKEM_DECK.findIndex((p) => p.id === nextProp.id);
                const timerSec = Number(pk.timerSec) || 25;
                state.pickem = {
                    idx: nextIdx >= 0 ? nextIdx : 0,
                    round: nextRound,
                    catFilter: pk.catFilter || 'all',
                    locked: false,
                    revealed: false,
                    resolved: false,
                    answerIdx: -1,
                    isDouble: nextRound % 5 === 0,
                    timerSec,
                    closesAt: Date.now() + timerSec * 1000,
                    recentIds: [...(pk.recentIds || []).slice(-12), nextProp.id],
                    game: pk.game || null,
                    q: { ...nextProp },
                    votes: {},
                    lastWinners: [],
                    roundSummary: null,
                    lastEventAt: 0
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'pickem', true));
                return;
            }

            // ---- OVER / UNDER ----
            if (action === 'ou_vote') {
                const ou = normalizeOu(state.ou);
                const pick = body.pick === 'over' ? 'over' : 'under';
                if (!ou.locked && !ou.revealed && pid) {
                    ou.votes[pid] = pick;
                    state.ou = ou;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'ou'));
                return;
            }
            if (action === 'ou_lock' || action === 'ou_unlock') {
                const ou = normalizeOu(state.ou);
                if (action === 'ou_lock') {
                    ou.locked = true;
                    ou.closesAt = 0;
                } else if (!ou.revealed) {
                    ou.locked = false;
                    ou.closesAt = Date.now() + (Number(ou.timerSec) || 25) * 1000;
                }
                state.ou = ou;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_toggle_double') {
                const ou = normalizeOu(state.ou);
                ou.isDouble = !ou.isDouble;
                state.ou = ou;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_set_cat') {
                const ou = normalizeOu(state.ou);
                const rawCat = String(body.cat || 'all').toLowerCase();
                ou.catFilter = OU_CATS.some((c) => c.id === rawCat) ? rawCat : 'all';
                const nextItem = pickNextOuLine(ou);
                const nextIdx = OU_DECK.findIndex((p) => p.id === nextItem.id);
                const timerSec = Number(ou.timerSec) || 25;
                state.ou = {
                    ...ou,
                    idx: nextIdx >= 0 ? nextIdx : 0,
                    locked: false,
                    revealed: false,
                    resolved: false,
                    outcome: '',
                    actualValue: null,
                    timerSec,
                    closesAt: Date.now() + timerSec * 1000,
                    recentIds: [...(ou.recentIds || []).slice(-20), nextItem.id],
                    autoGrade: false,
                    autoKind: '',
                    book: '',
                    item: { ...nextItem },
                    votes: {},
                    lastWinners: [],
                    roundSummary: null,
                    lastEventAt: 0
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_set_game') {
                const ou = normalizeOu(state.ou);
                ou.game = body.game ? sanitizePickemGame(body.game) : null;
                if (body.matchSport && ou.game) {
                    const lg = String(ou.game.league || '').toLowerCase();
                    let mapped = 'all';
                    if (lg.includes('nfl')) mapped = 'nfl';
                    else if (lg.includes('nba') || lg.includes('wnba')) mapped = 'nba';
                    else if (lg.includes('mlb')) mapped = 'mlb';
                    else if (lg.includes('nhl') || lg.includes('pwhl')) mapped = 'nhl';
                    else if (lg.includes('ncaaf') || lg.includes('cfb') || lg.includes('college football')) mapped = 'cfb';
                    ou.catFilter = OU_CATS.some((c) => c.id === mapped) ? mapped : 'all';
                    if (body.autoProp) {
                        const nextItem = pickNextOuLine(ou);
                        const nextIdx = OU_DECK.findIndex((p) => p.id === nextItem.id);
                        const timerSec = Number(ou.timerSec) || 25;
                        ou.idx = nextIdx >= 0 ? nextIdx : 0;
                        ou.item = { ...nextItem };
                        ou.recentIds = [...(ou.recentIds || []).slice(-20), nextItem.id];
                        ou.autoGrade = false;
                        ou.autoKind = '';
                        ou.book = '';
                        ou.locked = false;
                        ou.revealed = false;
                        ou.resolved = false;
                        ou.outcome = '';
                        ou.actualValue = null;
                        ou.votes = {};
                        ou.lastWinners = [];
                        ou.roundSummary = null;
                        ou.closesAt = Date.now() + timerSec * 1000;
                    }
                }
                state.ou = ou;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_sync_game') {
                const ou = normalizeOu(state.ou);
                if (ou.game && (!body.gameId || String(ou.game.gameId) === String(body.gameId))) {
                    const awayScore = Math.max(0, Number(body.awayScore) || 0);
                    const homeScore = Math.max(0, Number(body.homeScore) || 0);
                    const isFinal = !!body.isFinal;
                    ou.game = {
                        ...ou.game,
                        awayScore,
                        homeScore,
                        statusText: String(body.statusText || ou.game.statusText || 'LIVE').slice(0, 36),
                        isLive: !!body.isLive,
                        isFinal
                    };
                    // Auto-grade linked game total or spread line when game finishes
                    if (ou.autoGrade && !ou.resolved && isFinal) {
                        const lineVal = Number(ou.item?.line);
                        let actualValue = null;
                        if (ou.autoKind === 'total') actualValue = awayScore + homeScore;
                        else if (ou.autoKind === 'spread') actualValue = homeScore - awayScore;
                        if (actualValue !== null && Number.isFinite(lineVal)) {
                            const out = actualValue > lineVal ? 'over' : (actualValue < lineVal ? 'under' : 'push');
                            const base = ou.isDouble ? 200 : 100;
                            const winners = [];
                            let misses = 0, pushes = 0;
                            const loyaltyHits = [];
                            Object.entries(ou.votes || {}).forEach(([k, v]) => {
                                const pl = state.players && state.players[k];
                                if (out === 'push') {
                                    pushes++;
                                    if (pl) {
                                        if (!pl.scores) pl.scores = {};
                                        pl.scores.ou = Number(pl.scores.ou || 0) + 50;
                                        pl.score = Number(pl.score || 0) + 50;
                                        winners.push({ name: pl.name, avatar: pl.avatar || '⚖', pts: 50, streak: Number(pl.streaks?.ou || 0), push: true });
                                        loyaltyHits.push({ name: pl.name, avatar: pl.avatar || '⚖', pts: 50, isWin: false });
                                    }
                                } else if (v === out) {
                                    const nextStreak = Number((pl?.streaks && pl.streaks.ou) || 0) + 1;
                                    const pts = base + 25 * Math.min(4, nextStreak);
                                    bumpScore(state, k, 'ou', pts, false);
                                    if (pl) {
                                        pl.wins = Number(pl.wins || 0) + 1;
                                        winners.push({ name: pl.name, avatar: pl.avatar || '📈', pts, streak: nextStreak });
                                        loyaltyHits.push({ name: pl.name, avatar: pl.avatar || '📈', pts, isWin: true });
                                    }
                                } else {
                                    misses++;
                                    bumpScore(state, k, 'ou', 0, true);
                                }
                            });
                            winners.sort((a, b) => b.pts - a.pts || b.streak - a.streak);
                            ou.locked = true; ou.revealed = true; ou.resolved = true;
                            ou.outcome = out; ou.actualValue = actualValue; ou.closesAt = 0;
                            ou.lastWinners = winners.slice(0, 8);
                            ou.roundSummary = { outcome: out, actualValue, line: lineVal, winnersCount: out === 'push' ? 0 : winners.length, pushesCount: pushes, missesCount: misses, isDouble: !!ou.isDouble, ptsBase: out === 'push' ? 50 : base, topWinner: winners[0] || null, autoGraded: true };
                            ou.lastEventAt = Date.now();
                            if (loyaltyHits.length) {
                                try {
                                    const { recordLoyaltyPoints } = require('./loyalty.js');
                                    if (typeof recordLoyaltyPoints === 'function') {
                                        for (const w of loyaltyHits.slice(0, 12)) {
                                            await recordLoyaltyPoints({ room, name: w.name, avatar: w.avatar, game: 'arcade', points: w.pts, isWin: !!w.isWin });
                                        }
                                    }
                                } catch { /* non-fatal */ }
                            }
                        }
                    }
                    state.ou = ou;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_custom') {
                const ou = normalizeOu(state.ou);
                const label = String(body.label || '').trim().slice(0, 110);
                const lineNum = Number(body.line);
                if (!label || !Number.isFinite(lineNum)) {
                    res.status(400).json({ ok: false, error: 'Provide a valid stat label and numeric line' });
                    return;
                }
                const cat = String(body.cat || 'LIVE STAT LINE').trim().slice(0, 36).toUpperCase();
                const sport = String(body.sport || 'bar').trim().toLowerCase().slice(0, 16);
                const note = String(body.note || '').trim().slice(0, 110) || 'Bartender Live Stat Line';
                const timerSec = Math.max(10, Math.min(120, Number(body.timerSec) || Number(ou.timerSec) || 25));
                const nextGame = body.game !== undefined ? (body.game ? sanitizePickemGame(body.game) : null) : (ou.game || null);
                const autoKind = (body.autoKind === 'total' || body.autoKind === 'spread') ? body.autoKind : '';
                const autoGrade = !!(body.autoGrade && autoKind && nextGame);
                const book = String(body.book || '').trim().slice(0, 32);
                state.ou = {
                    ...ou,
                    round: ou.round + (ou.revealed ? 1 : 0),
                    locked: false,
                    revealed: false,
                    resolved: false,
                    outcome: '',
                    actualValue: null,
                    isDouble: !!body.isDouble,
                    timerSec,
                    closesAt: Date.now() + timerSec * 1000,
                    game: nextGame,
                    autoGrade,
                    autoKind,
                    book,
                    item: { id: `ouc_${Date.now()}`, sport, cat, label, line: lineNum, note },
                    votes: {},
                    lastWinners: [],
                    roundSummary: null,
                    lastEventAt: 0
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_resolve') {
                const ou = normalizeOu(state.ou);
                if (ou.resolved && !body.force) {
                    const storage = await saveRoom(room, state);
                    res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                    return;
                }
                const lineVal = Number(ou.item?.line);
                let out = '';
                let actualValue = null;
                if (body.actualValue !== undefined && body.actualValue !== null && String(body.actualValue).trim() !== '' && Number.isFinite(Number(body.actualValue))) {
                    actualValue = Number(body.actualValue);
                    if (Number.isFinite(lineVal)) {
                        out = actualValue > lineVal ? 'over' : (actualValue < lineVal ? 'under' : 'push');
                    }
                }
                if (!out) {
                    const rawOut = String(body.outcome || '').toLowerCase();
                    out = (rawOut === 'over' || rawOut === 'under' || rawOut === 'push') ? rawOut : 'over';
                }
                const base = ou.isDouble ? 200 : 100;
                const winners = [];
                let misses = 0;
                let pushes = 0;
                const loyaltyHits = [];
                Object.entries(ou.votes || {}).forEach(([k, v]) => {
                    const pl = state.players && state.players[k];
                    if (out === 'push') {
                        pushes++;
                        if (pl) {
                            if (!pl.scores) pl.scores = {};
                            pl.scores.ou = Number(pl.scores.ou || 0) + 50;
                            pl.score = Number(pl.score || 0) + 50;
                            winners.push({ name: pl.name, avatar: pl.avatar || '⚖', pts: 50, streak: Number(pl.streaks?.ou || 0), push: true });
                            loyaltyHits.push({ name: pl.name, avatar: pl.avatar || '⚖', pts: 50, isWin: false });
                        }
                    } else if (v === out) {
                        const nextStreak = Number((pl?.streaks && pl.streaks.ou) || 0) + 1;
                        const bonus = 25 * Math.min(4, nextStreak);
                        const pts = base + bonus;
                        bumpScore(state, k, 'ou', pts, false);
                        if (pl) {
                            pl.wins = Number(pl.wins || 0) + 1;
                            winners.push({ name: pl.name, avatar: pl.avatar || '📈', pts, streak: nextStreak });
                            loyaltyHits.push({ name: pl.name, avatar: pl.avatar || '📈', pts, isWin: true });
                        }
                    } else {
                        misses++;
                        bumpScore(state, k, 'ou', 0, true);
                    }
                });
                winners.sort((a, b) => b.pts - a.pts || b.streak - a.streak);
                ou.locked = true;
                ou.revealed = true;
                ou.resolved = true;
                ou.outcome = out;
                ou.actualValue = actualValue;
                ou.closesAt = 0;
                ou.lastWinners = winners.slice(0, 8);
                ou.roundSummary = {
                    outcome: out,
                    actualValue,
                    line: Number.isFinite(lineVal) ? lineVal : ou.item?.line,
                    winnersCount: out === 'push' ? 0 : winners.length,
                    pushesCount: pushes,
                    missesCount: misses,
                    isDouble: !!ou.isDouble,
                    ptsBase: out === 'push' ? 50 : base,
                    topWinner: winners[0] || null
                };
                ou.lastEventAt = Date.now();
                state.ou = ou;
                if (loyaltyHits.length) {
                    try {
                        const { recordLoyaltyPoints } = require('./loyalty.js');
                        if (typeof recordLoyaltyPoints === 'function') {
                            for (const w of loyaltyHits.slice(0, 12)) {
                                await recordLoyaltyPoints({ room, name: w.name, avatar: w.avatar, game: 'arcade', points: w.pts, isWin: !!w.isWin });
                            }
                        }
                    } catch { /* non-fatal */ }
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }
            if (action === 'ou_next') {
                const ou = normalizeOu(state.ou);
                const nextRound = ou.round + 1;
                const nextItem = pickNextOuLine(ou);
                const nextIdx = OU_DECK.findIndex((p) => p.id === nextItem.id);
                const timerSec = Number(ou.timerSec) || 25;
                state.ou = {
                    idx: nextIdx >= 0 ? nextIdx : 0,
                    round: nextRound,
                    catFilter: ou.catFilter || 'all',
                    locked: false,
                    revealed: false,
                    resolved: false,
                    outcome: '',
                    actualValue: null,
                    isDouble: nextRound % 5 === 0,
                    timerSec,
                    closesAt: Date.now() + timerSec * 1000,
                    recentIds: [...(ou.recentIds || []).slice(-20), nextItem.id],
                    game: ou.game || null,
                    autoGrade: false,
                    autoKind: '',
                    book: '',
                    item: { ...nextItem },
                    votes: {},
                    lastWinners: [],
                    roundSummary: null,
                    lastEventAt: 0
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'ou', true));
                return;
            }

            // ---- SURVIVOR (2-LIFE DEFAULT) ----
            if (action === 'surv_pick') {
                const sv = normalizeSurvivor(state.survivor);
                const p = state.players[pid];
                if (!p) { res.status(400).json({ ok: false, error: 'Join first' }); return; }
                const team = String(body.team || '').toUpperCase().slice(0, 10);
                if (!sv.locked && !sv.eliminated.includes(pid) && !(p.usedTeams || []).includes(team)) {
                    sv.picks[pid] = team;
                    state.survivor = sv;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'survivor'));
                return;
            }
            if (action === 'surv_set_mode') {
                const sv = normalizeSurvivor(state.survivor);
                const nextLives = Number(body.maxLives) === 1 ? 1 : 2;
                sv.maxLives = nextLives;
                if (sv.round === 1 && !sv.revealed) {
                    Object.keys(state.players || {}).forEach((id) => {
                        if (!sv.eliminated.includes(id)) sv.livesMap[id] = nextLives;
                    });
                }
                state.survivor = sv;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }
            if (action === 'surv_lock' || action === 'surv_unlock') {
                const sv = normalizeSurvivor(state.survivor);
                sv.locked = action === 'surv_lock';
                state.survivor = sv;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }
            if (action === 'surv_set_slate') {
                const sv = normalizeSurvivor(state.survivor);
                const cleanUrl = (u) => /^https?:\/\//i.test(String(u || '')) ? String(u).slice(0, 300) : '';
                const cleanCol = (c, fb) => /^#[0-9a-f]{3,8}$/i.test(String(c || '').trim()) ? String(c).trim() : fb;
                if (Array.isArray(body.matchups) && body.matchups.length) {
                    sv.matchups = body.matchups.slice(0, 8).map((m, idx) => ({
                        id: String(m.id || m.gameId || `sv_${Date.now()}_${idx}`).slice(0, 40),
                        gameId: String(m.gameId || '').slice(0, 40),
                        league: String(m.league || '').toUpperCase().slice(0, 12),
                        away: String(m.away || 'AWAY').toUpperCase().slice(0, 10),
                        home: String(m.home || 'HOME').toUpperCase().slice(0, 10),
                        awayName: String(m.awayName || '').slice(0, 26),
                        homeName: String(m.homeName || '').slice(0, 26),
                        awayLogo: cleanUrl(m.awayLogo),
                        homeLogo: cleanUrl(m.homeLogo),
                        awayColor: cleanCol(m.awayColor, '#1e3a8a'),
                        homeColor: cleanCol(m.homeColor, '#7f1d1d'),
                        awayScore: Math.max(0, Math.round(Number(m.awayScore) || 0)),
                        homeScore: Math.max(0, Math.round(Number(m.homeScore) || 0)),
                        statusText: String(m.statusText || '').slice(0, 32),
                        isLive: !!m.isLive,
                        isFinal: !!m.isFinal,
                        winner: ''
                    }));
                }
                if (body.clearPicks) {
                    sv.picks = {};
                    sv.locked = false;
                    sv.revealed = false;
                    sv.results = {};
                    sv.resolvedPids = [];
                }
                state.survivor = sv;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }
            if (action === 'surv_sync_scores') {
                const sv = normalizeSurvivor(state.survivor);
                const updates = Array.isArray(body.updates) ? body.updates : [];
                updates.forEach((u) => {
                    const m = sv.matchups.find((x) => (u.gameId && String(x.gameId) === String(u.gameId)) || (u.id && String(x.id) === String(u.id)));
                    if (!m) return;
                    if (Number.isFinite(Number(u.awayScore))) m.awayScore = Math.max(0, Math.round(Number(u.awayScore)));
                    if (Number.isFinite(Number(u.homeScore))) m.homeScore = Math.max(0, Math.round(Number(u.homeScore)));
                    if (u.statusText !== undefined) m.statusText = String(u.statusText || '').slice(0, 32);
                    if (typeof u.isLive === 'boolean') m.isLive = u.isLive;
                    if (typeof u.isFinal === 'boolean') m.isFinal = u.isFinal;
                    if (m.isFinal && m.awayScore !== m.homeScore) {
                        m.winner = m.awayScore > m.homeScore ? m.away : m.home;
                        sv.results[m.id] = m.winner;
                    }
                });
                state.survivor = sv;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }
            if (action === 'surv_resolve') {
                const sv = normalizeSurvivor(state.survivor);
                const winnersIn = (body.winners && typeof body.winners === 'object') ? body.winners : {};
                const explicitLosers = new Set(Array.isArray(body.losers) ? body.losers.map((x) => String(x).toUpperCase()) : []);
                const decidedLosers = new Set(explicitLosers);
                const decidedWinners = new Set();

                sv.matchups.forEach((m) => {
                    let w = String(winnersIn[m.id] || winnersIn[m.gameId] || m.winner || '').toUpperCase();
                    if (!w && m.isFinal && m.awayScore !== m.homeScore) w = m.awayScore > m.homeScore ? m.away : m.home;
                    if (w && (w === m.away || w === m.home)) {
                        m.winner = w;
                        sv.results[m.id] = w;
                        decidedWinners.add(w);
                        decidedLosers.add(w === m.away ? m.home : m.away);
                    }
                });

                sv.locked = true;
                sv.revealed = true;
                const resolvedSet = new Set(sv.resolvedPids || []);
                let survivedCount = 0, struckCount = 0, knockedCount = 0;

                Object.entries(sv.picks || {}).forEach(([k, tmRaw]) => {
                    if (resolvedSet.has(k)) return;
                    const p = state.players[k]; if (!p) return;
                    const tm = String(tmRaw || '').toUpperCase();
                    const won = decidedWinners.has(tm);
                    const lost = decidedLosers.has(tm);
                    if (!won && !lost) return; // game still live/undecided — wait!

                    resolvedSet.add(k);
                    p.usedTeams = Array.from(new Set([...(p.usedTeams || []), tm]));
                    const curLives = Number.isFinite(Number(sv.livesMap[k])) ? Number(sv.livesMap[k]) : sv.maxLives;
                    if (lost) {
                        const nextLives = Math.max(0, curLives - 1);
                        sv.livesMap[k] = nextLives;
                        if (nextLives <= 0) {
                            if (!sv.eliminated.includes(k)) {
                                sv.eliminated.push(k);
                                sv.fallen.push({ name: p.name, avatar: p.avatar || '💀', team: tm, round: sv.round });
                            }
                            knockedCount++;
                            bumpScore(state, k, 'survivor', 0, true);
                        } else {
                            struckCount++;
                            bumpScore(state, k, 'survivor', 0, true);
                        }
                    } else {
                        sv.livesMap[k] = curLives;
                        survivedCount++;
                        bumpScore(state, k, 'survivor', 100, false);
                    }
                });
                sv.resolvedPids = Array.from(resolvedSet);
                const totalPlayers = Object.keys(state.players || {}).length;
                const aliveIds = Object.keys(state.players || {}).filter((id) => !sv.eliminated.includes(id));
                sv.wipeout = totalPlayers > 0 && aliveIds.length === 0;
                if (totalPlayers >= 2 && aliveIds.length === 1 && !sv.champion) {
                    const cid = aliveIds[0];
                    const cp = state.players[cid];
                    const cLives = Number.isFinite(Number(sv.livesMap[cid])) ? Number(sv.livesMap[cid]) : sv.maxLives;
                    cp.wins = (cp.wins || 0) + 1;
                    if (!cp.scores) cp.scores = {};
                    cp.scores.survivor = Number(cp.scores.survivor || 0) + 500;
                    sv.champion = { name: cp.name, avatar: cp.avatar || '🏆', score: cp.scores.survivor, lives: cLives, round: sv.round };
                    try {
                        const { recordLoyaltyPoints } = require('./loyalty.js');
                        if (typeof recordLoyaltyPoints === 'function') {
                            await recordLoyaltyPoints({ room, name: cp.name, avatar: cp.avatar, game: 'arcade', points: 500, isWin: true });
                        }
                    } catch (_) {}
                }
                sv.roundSummary = { survivedCount, struckCount, knockedCount, at: Date.now() };
                sv.lastEventAt = Date.now();
                state.survivor = sv;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }
            if (action === 'surv_next') {
                const sv = normalizeSurvivor(state.survivor);
                if (body.resetEliminated) {
                    const keepLives = sv.maxLives;
                    const keepMatchups = sv.matchups.map((m) => ({ ...m, winner: '' }));
                    state.survivor = { ...defaultSurvivorState(), maxLives: keepLives, matchups: keepMatchups };
                    Object.values(state.players || {}).forEach((p) => { p.usedTeams = []; });
                } else {
                    sv.round = (sv.round || 1) + 1;
                    sv.locked = false;
                    sv.revealed = false;
                    sv.picks = {};
                    sv.results = {};
                    sv.resolvedPids = [];
                    sv.roundSummary = null;
                    sv.matchups = sv.matchups.map((m) => ({ ...m, winner: '' }));
                    state.survivor = sv;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'survivor', true));
                return;
            }

            // ---- HIGHER / LOWER ----
            if (action === 'hilow_vote') {
                const hl = normalizeHilow(state.hilow);
                const pick = body.pick === 'higher' ? 'higher' : 'lower';
                if (!hl.locked && !hl.revealed && !hl.eliminated.includes(pid) && pid) {
                    hl.votes[pid] = pick;
                    state.hilow = hl;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'hilow'));
                return;
            }
            if (action === 'hilow_lock' || action === 'hilow_unlock') {
                const hl = normalizeHilow(state.hilow);
                if (action === 'hilow_lock') {
                    hl.locked = true;
                    hl.closesAt = 0;
                } else if (!hl.revealed) {
                    hl.locked = false;
                    hl.closesAt = Date.now() + (Number(hl.timerSec) || 15) * 1000;
                }
                state.hilow = hl;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                return;
            }
            if (action === 'hilow_toggle_double') {
                const hl = normalizeHilow(state.hilow);
                hl.isDouble = !hl.isDouble;
                state.hilow = hl;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                return;
            }
            if (action === 'hilow_set_cat') {
                const hl = normalizeHilow(state.hilow);
                const rawCat = String(body.cat || 'all').toLowerCase();
                hl.catFilter = HILOW_CATS.some((c) => c.id === rawCat) ? rawCat : 'all';
                const nextCard = pickNextHilowCard(hl);
                const nextIdx = HILOW_DECK.findIndex((p) => p.id === nextCard.id);
                const timerSec = Number(hl.timerSec) || 15;
                state.hilow = {
                    ...hl,
                    idx: nextIdx >= 0 ? nextIdx : 0,
                    locked: false,
                    revealed: false,
                    resolved: false,
                    timerSec,
                    closesAt: Date.now() + timerSec * 1000,
                    recentIds: [...(hl.recentIds || []).slice(-24), nextCard.id],
                    card: { ...nextCard },
                    votes: {},
                    eliminated: [],
                    lastWinners: [],
                    roundSummary: null,
                    lastEventAt: 0
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                return;
            }
            if (action === 'hilow_reveal') {
                const hl = normalizeHilow(state.hilow);
                if (hl.resolved && !body.force) {
                    const storage = await saveRoom(room, state);
                    res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                    return;
                }
                const card = hl.card || HILOW_DECK[0];
                const lv = Number(card.left?.val);
                const rv = Number(card.right?.val);
                const isTie = lv === rv;
                const correct = isTie ? 'tie' : (rv > lv ? 'higher' : 'lower');
                const base = hl.isDouble ? 200 : 100;
                const winners = [];
                let misses = 0;
                const loyaltyHits = [];
                Object.entries(hl.votes || {}).forEach(([k, v]) => {
                    const pl = state.players && state.players[k];
                    if (isTie || v === correct) {
                        const nextStreak = Number((pl?.streaks && pl.streaks.hilow) || 0) + 1;
                        const pts = base + 25 * Math.min(4, nextStreak);
                        bumpScore(state, k, 'hilow', pts, false);
                        if (pl) {
                            pl.wins = Number(pl.wins || 0) + 1;
                            winners.push({ name: pl.name, avatar: pl.avatar || '🔼', pts, streak: nextStreak });
                            loyaltyHits.push({ name: pl.name, avatar: pl.avatar || '🔼', pts, isWin: true });
                        }
                    } else {
                        misses++;
                        bumpScore(state, k, 'hilow', 0, true);
                    }
                });
                winners.sort((a, b) => b.pts - a.pts || b.streak - a.streak);
                hl.locked = true;
                hl.revealed = true;
                hl.resolved = true;
                hl.closesAt = 0;
                hl.lastWinners = winners.slice(0, 8);
                hl.roundSummary = {
                    correct,
                    leftVal: lv,
                    rightVal: rv,
                    diff: +(rv - lv).toFixed(1),
                    unit: card.unit || '',
                    rightName: card.right?.name || '',
                    winnersCount: winners.length,
                    missesCount: misses,
                    isDouble: !!hl.isDouble,
                    ptsBase: base,
                    topWinner: winners[0] || null
                };
                hl.lastEventAt = Date.now();
                state.hilow = hl;
                if (loyaltyHits.length) {
                    try {
                        const { recordLoyaltyPoints } = require('./loyalty.js');
                        if (typeof recordLoyaltyPoints === 'function') {
                            for (const w of loyaltyHits.slice(0, 12)) {
                                await recordLoyaltyPoints({ room, name: w.name, avatar: w.avatar, game: 'arcade', points: w.pts, isWin: !!w.isWin });
                            }
                        }
                    } catch { /* non-fatal */ }
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                return;
            }
            if (action === 'hilow_next') {
                const hl = normalizeHilow(state.hilow);
                const nextRound = hl.round + 1;
                const nextCard = pickNextHilowCard(hl);
                const nextIdx = HILOW_DECK.findIndex((p) => p.id === nextCard.id);
                const timerSec = Number(hl.timerSec) || 15;
                state.hilow = {
                    idx: nextIdx >= 0 ? nextIdx : 0,
                    round: nextRound,
                    catFilter: hl.catFilter || 'all',
                    locked: false,
                    revealed: false,
                    resolved: false,
                    isDouble: nextRound % 5 === 0,
                    timerSec,
                    closesAt: Date.now() + timerSec * 1000,
                    recentIds: [...(hl.recentIds || []).slice(-24), nextCard.id],
                    card: { ...nextCard },
                    votes: {},
                    eliminated: [],
                    lastWinners: [],
                    roundSummary: null,
                    lastEventAt: 0
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'hilow', true));
                return;
            }

            // ---- NAME THAT TUNE ----
            if (action === 'tune_vote') {
                const idx = Number(body.idx);
                if (!state.tune.locked && idx >= 0 && idx < (state.tune.q?.opts || []).length) {
                    state.tune.votes[pid] = { idx, at: Date.now() };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'tune'));
                return;
            }
            if (action === 'tune_hard') {
                state.tune.hardMode = typeof body.hardMode === 'boolean' ? body.hardMode : !state.tune.hardMode;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'tune', true));
                return;
            }
            if (action === 'tune_show_mode') {
                state.tune.showMode = typeof body.showMode === 'boolean' ? body.showMode : !(state.tune.showMode !== false);
                if (!state.tune.showMode) state.tune.showComplete = false;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'tune', true));
                return;
            }
            if (action === 'tune_new_show') {
                Object.values(state.players || {}).forEach((p) => {
                    if (p && p.scores) p.scores.tune = 0;
                    if (p && p.streaks) p.streaks.tune = 0;
                });
                const validGenre = TUNE_GENRES.some((g) => g.id === (body.genre || state.tune.genre)) ? (body.genre || state.tune.genre || 'all') : 'all';
                const prevId = state.tune.q ? state.tune.q.id : '';
                const prevRecent = Array.isArray(state.tune.recentIds) ? state.tune.recentIds : [];
                const nextQ = await buildTuneQuestion(validGenre, prevId, prevRecent, { roundNum: 1 });
                const nextRecent = [...prevRecent.filter((id) => id !== nextQ.id), nextQ.id].slice(-40);
                state.tune = {
                    idx: (state.tune.idx || 0) + 1,
                    genre: validGenre,
                    locked: false,
                    revealed: false,
                    hardMode: Boolean(state.tune.hardMode),
                    showMode: true,
                    showRound: 1,
                    showComplete: false,
                    roundWinner: null,
                    hotStreaks: [],
                    podium: [],
                    recentIds: nextRecent,
                    q: nextQ,
                    votes: {},
                    openedAt: Date.now()
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'tune', true));
                return;
            }
            if (action === 'tune_reveal') {
                const q = state.tune.q || TUNE_DECK[0];
                const wasRevealed = Boolean(state.tune.revealed);
                state.tune.locked = true;
                state.tune.revealed = true;
                if (!wasRevealed) {
                    const mult = q.isDouble ? 2 : 1;
                    let bestWinner = null;
                    Object.entries(state.tune.votes || {}).forEach(([k, v]) => {
                        const ok = Number(v.idx) === q.ans;
                        const sec = Math.max(0, (Number(v.at || 0) - Number(state.tune.openedAt || 0)) / 1000);
                        const speedBonus = Math.max(0, Math.round(50 - sec * 2.5));
                        const pts = ok ? (100 + speedBonus) * mult : 0;
                        bumpScore(state, k, 'tune', pts, !ok);
                        if (ok && state.players && state.players[k]) {
                            const cand = { name: state.players[k].name, avatar: state.players[k].avatar || '🎵', pts, sec: Number(sec.toFixed(1)), at: Number(v.at || 0) };
                            if (!bestWinner || cand.pts > bestWinner.pts || (cand.pts === bestWinner.pts && cand.at < bestWinner.at)) {
                                bestWinner = cand;
                            }
                        }
                    });
                    if (bestWinner) delete bestWinner.at;
                    state.tune.roundWinner = bestWinner;
                    state.tune.hotStreaks = Object.values(state.players || {})
                        .filter((p) => Number((p.streaks && p.streaks.tune) || 0) >= 2)
                        .map((p) => ({ name: p.name, avatar: p.avatar || '🎵', streak: Number(p.streaks.tune) }))
                        .sort((a, b) => b.streak - a.streak)
                        .slice(0, 4);
                    if (state.tune.showMode !== false && Number(state.tune.showRound || 1) >= 10) {
                        const top = getLeaderboard(state, 'tune').slice(0, 3);
                        state.tune.podium = top.map(({ name, avatar, score, streak }) => ({ name, avatar, score, streak }));
                        state.tune.showComplete = true;
                        if (top[0] && top[0].score > 0 && state.players[top[0].id]) {
                            state.players[top[0].id].wins = Number(state.players[top[0].id].wins || 0) + 1;
                        }
                    }
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'tune', true));
                return;
            }
            if (action === 'tune_next' || action === 'tune_genre') {
                const nextGenre = typeof body.genre === 'string' ? body.genre.toLowerCase().trim() : (state.tune.genre || 'all');
                const validGenre = TUNE_GENRES.some((g) => g.id === nextGenre) ? nextGenre : 'all';
                const prevId = state.tune.q ? state.tune.q.id : '';
                const prevRecent = Array.isArray(state.tune.recentIds) ? state.tune.recentIds : [];
                const showMode = state.tune.showMode !== false;
                let nextShowRound = Number(state.tune.showRound || 1) + (action === 'tune_genre' ? 0 : 1);
                if (nextShowRound < 1) nextShowRound = 1;
                if (showMode && state.tune.showComplete) nextShowRound = 1;
                else if (showMode && nextShowRound > 10) nextShowRound = 1;
                const nextQ = await buildTuneQuestion(validGenre, prevId, prevRecent, { roundNum: showMode ? nextShowRound : (Number(state.tune.idx || 0) + 2) });
                const nextRecent = [...prevRecent.filter((id) => id !== nextQ.id), nextQ.id].slice(-40);
                state.tune = {
                    idx: (state.tune.idx || 0) + 1,
                    genre: validGenre,
                    locked: false,
                    revealed: false,
                    hardMode: Boolean(state.tune.hardMode),
                    showMode,
                    showRound: nextShowRound,
                    showComplete: false,
                    roundWinner: null,
                    hotStreaks: [],
                    podium: [],
                    recentIds: nextRecent,
                    q: nextQ,
                    votes: {},
                    openedAt: Date.now()
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'tune', true));
                return;
            }

            // ---- LUCKY KENO ----
            if (action === 'keno_pick') {
                const kn = normalizeKeno(state.keno);
                const nums = Array.isArray(body.nums) ? Array.from(new Set(body.nums.map(Number).filter((n) => n >= 1 && n <= 80))).slice(0, 10) : [];
                if (kn.phase === 'picking' && pid) {
                    if (nums.length) kn.picks[pid] = nums;
                    else delete kn.picks[pid];
                    state.keno = kn;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'keno'));
                return;
            }
            if (action === 'keno_toggle_bonus') {
                const kn = normalizeKeno(state.keno);
                kn.bonusMode = !kn.bonusMode;
                state.keno = kn;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'keno', true));
                return;
            }
            if (action === 'keno_draw') {
                const kn = normalizeKeno(state.keno);
                kn.phase = 'drawing';
                if (kn.drawn.length < 20) {
                    const used = new Set(kn.drawn);
                    const avail = [];
                    for (let n = 1; n <= 80; n++) if (!used.has(n)) avail.push(n);
                    const count = Math.min(avail.length, Math.max(1, Number(body.count) || (20 - used.size)));
                    for (let i = 0; i < count; i++) {
                        const j = Math.floor(Math.random() * avail.length);
                        kn.drawn.push(avail.splice(j, 1)[0]);
                    }
                    if (kn.drawn.length >= 20) {
                        kn.phase = 'done';
                        if (kn.bonusMode && !kn.bullsEye) {
                            // 20th drawn ball is the golden 2X Bullseye Bonus Ball!
                            kn.bullsEye = kn.drawn[kn.drawn.length - 1];
                        }
                        if (!kn.scored) {
                            kn.scored = true;
                            const ds = new Set(kn.drawn);
                            const winners = [];
                            const loyaltyHits = [];
                            Object.entries(kn.picks || {}).forEach(([k, nums]) => {
                                const arr = Array.isArray(nums) ? nums : [];
                                const hits = arr.filter((n) => ds.has(n)).length;
                                const hitBE = !!(kn.bonusMode && kn.bullsEye && arr.includes(kn.bullsEye));
                                const pts = calcKenoPayout(arr.length, hits, hitBE);
                                bumpScore(state, k, 'keno', pts, pts === 0);
                                const pl = state.players && state.players[k];
                                if (pl && pts > 0) {
                                    pl.wins = Number(pl.wins || 0) + 1;
                                    winners.push({ name: pl.name, avatar: pl.avatar || '🎯', hits, count: arr.length, hitBullsEye: hitBE, pts });
                                    loyaltyHits.push({ name: pl.name, avatar: pl.avatar || '🎯', pts });
                                }
                            });
                            winners.sort((a, b) => b.pts - a.pts || b.hits - a.hits);
                            kn.roundWinners = winners.slice(0, 8);
                            kn.history = [...(kn.history || []).slice(-9), kn.drawn.slice()];
                            kn.lastEventAt = Date.now();
                            if (loyaltyHits.length) {
                                try {
                                    const { recordLoyaltyPoints } = require('./loyalty.js');
                                    if (typeof recordLoyaltyPoints === 'function') {
                                        for (const w of loyaltyHits.slice(0, 12)) {
                                            await recordLoyaltyPoints({ room, name: w.name, avatar: w.avatar, game: 'arcade', points: w.pts, isWin: true });
                                        }
                                    }
                                } catch { /* non-fatal */ }
                            }
                        }
                    }
                }
                state.keno = kn;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'keno', true));
                return;
            }
            if (action === 'keno_next') {
                const kn = normalizeKeno(state.keno);
                state.keno = {
                    round: kn.round + 1,
                    phase: 'picking',
                    drawn: [],
                    picks: {},
                    bullsEye: null,
                    bonusMode: kn.bonusMode,
                    scored: false,
                    history: kn.history || [],
                    roundWinners: [],
                    lastEventAt: 0
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'keno', true));
                return;
            }

            // ---- BAR POLLS ----
            if (action === 'poll_vote') {
                const pl = normalizePolls(state.polls);
                const idx = Number(body.idx);
                if (!pl.closed && pid && idx >= 0 && idx < (pl.q?.opts || []).length) {
                    pl.votes[pid] = idx;
                    state.polls = pl;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'polls'));
                return;
            }
            if (action === 'poll_set_cat') {
                const pl = normalizePolls(state.polls);
                const nextCat = POLL_CATS.some((c) => c.id === body.cat) ? body.cat : 'all';
                const { picked, idx } = pickNextPoll(pl, nextCat);
                state.polls = {
                    round: pl.round + 1,
                    idx,
                    catFilter: nextCat,
                    closed: false,
                    scored: false,
                    q: picked,
                    votes: {},
                    history: [...(pl.history || []).slice(-17), picked.id],
                    lastWinners: pl.lastWinners || [],
                    lastEventAt: Date.now()
                };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'polls', true));
                return;
            }
            if (action === 'poll_next') {
                const pl = normalizePolls(state.polls);
                if (body.customQ && Array.isArray(body.customOpts) && body.customOpts.length >= 2) {
                    const cleanOpts = body.customOpts.map((o) => String(o || '').trim().slice(0, 36)).filter(Boolean).slice(0, 4);
                    if (cleanOpts.length >= 2) {
                        state.polls = {
                            round: pl.round + 1,
                            idx: pl.idx + 1,
                            catFilter: pl.catFilter,
                            closed: false,
                            scored: false,
                            q: {
                                id: 'custom-' + Date.now(),
                                cat: 'custom',
                                catLabel: String(body.customCat || 'CUSTOM POLL').trim().slice(0, 20).toUpperCase() || 'CUSTOM POLL',
                                q: String(body.customQ).trim().slice(0, 110),
                                opts: cleanOpts
                            },
                            votes: {},
                            history: pl.history || [],
                            lastWinners: pl.lastWinners || [],
                            lastEventAt: Date.now()
                        };
                    }
                } else {
                    const { picked, idx } = pickNextPoll(pl, pl.catFilter);
                    state.polls = {
                        round: pl.round + 1,
                        idx,
                        catFilter: pl.catFilter,
                        closed: false,
                        scored: false,
                        q: picked,
                        votes: {},
                        history: [...(pl.history || []).slice(-17), picked.id],
                        lastWinners: pl.lastWinners || [],
                        lastEventAt: Date.now()
                    };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'polls', true));
                return;
            }
            if (action === 'poll_close') {
                const pl = normalizePolls(state.polls);
                pl.closed = !pl.closed;
                if (pl.closed && !pl.scored) {
                    const optCount = (pl.q?.opts || []).length;
                    const counts = Array(optCount).fill(0);
                    Object.values(pl.votes || {}).forEach((v) => { const idx = Number(v); if (idx >= 0 && idx < optCount) counts[idx]++; });
                    const maxVotes = Math.max(0, ...counts);
                    if (maxVotes > 0) {
                        pl.scored = true;
                        const winSet = new Set(counts.map((c, i) => (c === maxVotes ? i : -1)).filter((i) => i >= 0));
                        const winners = [];
                        const loyaltyHits = [];
                        Object.entries(pl.votes || {}).forEach(([k, vIdx]) => {
                            const pickedWin = winSet.has(Number(vIdx));
                            const pts = pickedWin ? 75 : 25;
                            bumpScore(state, k, 'polls', pts, false);
                            const user = state.players && state.players[k];
                            if (user) {
                                if (pickedWin) user.wins = Number(user.wins || 0) + 1;
                                if (pickedWin) winners.push({ name: user.name, avatar: user.avatar || '📊', pts });
                                loyaltyHits.push({ name: user.name, avatar: user.avatar || '📊', pts, isWin: pickedWin });
                            }
                        });
                        pl.lastWinners = winners.slice(0, 8);
                        pl.lastEventAt = Date.now();
                        if (loyaltyHits.length) {
                            try {
                                const { recordLoyaltyPoints } = require('./loyalty.js');
                                if (typeof recordLoyaltyPoints === 'function') {
                                    for (const w of loyaltyHits.slice(0, 12)) {
                                        await recordLoyaltyPoints({ room, name: w.name, avatar: w.avatar, game: 'arcade', points: w.pts, isWin: w.isWin });
                                    }
                                }
                            } catch { /* non-fatal */ }
                        }
                    }
                }
                state.polls = pl;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'polls', true));
                return;
            }

            // ---- DERBY HORSE RACE ----
            if (action === 'derby_bet') {
                const idx = Number(body.horseIdx);
                if (state.derby.phase === 'betting' && idx >= 0 && idx < DERBY_HORSES.length) state.derby.bets[pid] = idx;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, pid, 'derby'));
                return;
            }
            if (action === 'derby_theme') {
                const cur = sanitizeTrackTheme(state.derby.trackTheme);
                const next = typeof body.trackTheme === 'string'
                    ? sanitizeTrackTheme(body.trackTheme)
                    : DERBY_TRACK_THEMES[(DERBY_TRACK_THEMES.indexOf(cur) + 1) % DERBY_TRACK_THEMES.length];
                state.derby.trackTheme = next;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'derby', true));
                return;
            }
            if (action === 'derby_custom') {
                state.derby.customNames = sanitizeCustomHorses(body.customNames);
                if (state.derby.phase === 'betting') {
                    state.derby.horses = rollDerbyHorses(state.derby.horses, state.derby.customNames);
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'derby', true));
                return;
            }
            if (action === 'derby_race') {
                const horses = Array.isArray(state.derby.horses) && state.derby.horses.length ? state.derby.horses : DERBY_HORSES;
                const order = weightedDerbyOrder(horses);
                state.derby.phase = 'racing';
                state.derby.order = order;
                state.derby.winnerIdx = -1;
                state.derby.winners = [];
                state.derby.scored = false;
                state.derby.raceStartedAt = Date.now();
                state.derby.raceDurationMs = 8500;
                state.derby.raceSeed = Math.floor(Math.random() * 1e9) + 1;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'derby', true));
                return;
            }
            if (action === 'derby_finish') {
                finalizeDerbyIfDue(state, true);
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'derby', true));
                return;
            }
            if (action === 'derby_next') {
                const trackTheme = sanitizeTrackTheme(state.derby.trackTheme);
                const customNames = sanitizeCustomHorses(body.customNames !== undefined ? body.customNames : state.derby.customNames);
                state.derby = { round: (state.derby.round || 1) + 1, phase: 'betting', trackTheme, customNames, horses: rollDerbyHorses(state.derby.horses, customNames), bets: {}, order: [], winnerIdx: -1, winners: [], raceStartedAt: 0, raceDurationMs: 8500, raceSeed: 0, scored: false };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'derby', true));
                return;
            }

            // ---- PRIZE WHEEL ----
            if (action === 'wheel_spin') {
                const wh = normalizeWheel(state.wheel);
                const slices = wh.slices;
                const pick = pickWeightedSliceIdx(slices);
                const seg = 360 / slices.length;
                const spins = wh.spins + 1;
                const jitter = (Math.random() - 0.5) * seg * 0.58;
                const targetAngle = spins * 1800 + (360 - (pick * seg + seg / 2 + jitter));
                let winnerPlayer = null;
                if (body.drawPlayer) {
                    const pList = Object.values(state.players || {});
                    if (pList.length) {
                        const wp = pList[Math.floor(Math.random() * pList.length)];
                        winnerPlayer = { name: wp.name, avatar: wp.avatar || '🎉' };
                    }
                }
                const claimCode = `MB-${1000 + Math.floor(Math.random() * 9000)}`;
                const winSlice = slices[pick];
                wh.lastIdx = pick;
                wh.spins = spins;
                wh.targetAngle = Math.round(targetAngle * 10) / 10;
                wh.spinStartedAt = Date.now();
                wh.winnerPlayer = winnerPlayer;
                wh.claimCode = claimCode;
                wh.history = [
                    { spin: spins, label: winSlice.label, color: winSlice.color, playerName: winnerPlayer?.name || '', playerAvatar: winnerPlayer?.avatar || '', at: Date.now() },
                    ...wh.history
                ].slice(0, 12);
                state.wheel = wh;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'wheel', true));
                return;
            }
            if (action === 'wheel_preset') {
                const key = String(body.preset || 'happy_hour');
                const p = WHEEL_PRESETS[key];
                if (p) {
                    state.wheel = { ...defaultWheelState(), preset: key, slices: p.slices.map((s) => ({ ...s })) };
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'wheel', true));
                return;
            }
            if (action === 'wheel_remove_last') {
                const wh = normalizeWheel(state.wheel);
                if (wh.lastIdx >= 0 && wh.slices.length > 2) {
                    wh.slices.splice(wh.lastIdx, 1);
                    wh.lastIdx = -1;
                    wh.winnerPlayer = null;
                    wh.claimCode = '';
                    wh.preset = 'custom';
                    state.wheel = wh;
                }
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'wheel', true));
                return;
            }
            if (action === 'wheel_reset') {
                const wh = normalizeWheel(state.wheel);
                state.wheel = { ...wh, lastIdx: -1, spins: 0, targetAngle: 0, spinStartedAt: 0, winnerPlayer: null, claimCode: '', history: [] };
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'wheel', true));
                return;
            }
            if (action === 'wheel_slices' && Array.isArray(body.slices) && body.slices.length >= 2) {
                const wh = normalizeWheel(state.wheel);
                wh.slices = sanitizeWheelSlices(body.slices);
                wh.preset = 'custom';
                wh.lastIdx = -1;
                wh.winnerPlayer = null;
                wh.claimCode = '';
                state.wheel = wh;
                const storage = await saveRoom(room, state);
                res.status(200).json(buildPublicPayload(state, storage, '', 'wheel', true));
                return;
            }

            res.status(400).json({ ok: false, error: 'Unknown action: ' + action });
            return;
        }

        res.status(405).json({ ok: false, error: 'Method not allowed' });
    } catch (err) {
        res.status(500).json({ ok: false, error: String(err && err.message ? err.message : err) });
    }
};
