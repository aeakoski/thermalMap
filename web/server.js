const express = require('express')
const app = express()
const request = require('request')
var path = require('path')
var bodyParser = require('body-parser')

var port = 8080
var elasticAddress = 'http://127.0.0.1:9200' // http://37.139.3.211:9200

// bodyParser will let us get data from a POST
app.use(bodyParser.urlencoded({ extended: true }))
app.use(bodyParser.json())

// Makes files in public dir accessable to the public
app.use(express.static('public'))

var checkUserInput = function (inp) {
  if ((/^[a-z0-9åäöÅÄÖ ]+$/i.test(inp)) && (inp !== '') && (inp.length < 65)) { return true }
  console.log('WRONG')
  return false
}

app.get('/', function (req, res) {
  res.sendFile('./public/index.html')
})

app.post('/thermals/fetch', bodyParser.json(), function (req, res) {
  // Prepare a request to Elastic in order to get the thermals in the db
  // console.log(req.body);
  var options = { method: 'POST',
    url: elasticAddress + '/map/thermals/_search',
    headers: { 'content-type': 'application/json' },
    body: {
      'size': 10000,
      'query': {
        'bool': {
          'must': [
            {
              'geo_bounding_box': {'geometry.coordinates': req.body['geometry.coordinates']}
            },
            {
              'bool': {
                'should': []
              }
            },
            {
              'bool': {
                'should': []
              }
            }
          ]
        }
      }
    },
    json: true }

  req.body.pilots.forEach(function (pilot) {
    if (checkUserInput(pilot)) {
      options.body.query.bool.must[1].bool.should.push({
        'match': {
          'properties.pilot': {
            'query': pilot,
            'operator': 'and'
          }
        }
      })
    }
  })

  req.body.clubs.forEach(function (club) {
    if (checkUserInput(club)) {
      options.body.query.bool.must[2].bool.should.push({
        'match': {
          'properties.club': {
            'query': club,
            'operator': 'and'
          }
        }
      })
    }
  })

  // TODO Vad händer om elasticsearch är avstängt på servern?

  request(options, function (error, response, body) {
    if (error) {
      res.status(400)
      res.json({ error: 'Not found' })
      console.log('400 Error 1 in POST /thermals/fetch')
      return
    };

    if (!body.hits) {
      res.status(400)
      res.json({ error: 'Not found' })
      console.log('400 Error 2 in POST /thermals/fetch')
      return
    }

    if (!body.hits.hits) {
      res.status(400)
      res.json({ error: 'Not found' })
      console.log('400 Error 2 in POST /thermals/fetch')
      return
    }

    var responeJSON = {'list': []}

    body.hits.hits.forEach(function (element) {
      responeJSON.list.push({'properties': element._source.properties, 'geometry': element._source.geometry})
    })

    res.status(200)
    res.send(responeJSON)
  })
})

app.post('/thermals/countinbox', bodyParser.json(), function (req, res) {
  // Prepare a request to Elastic in order to get the number of thermals in the
  // specified map box boundaries

  var options = { method: 'POST',
    url: elasticAddress + '/map/thermals/_count',
    headers: { 'content-type': 'application/json' },
    body: {
      'query': {
        'bool': {
          'must': [
            {
              'geo_bounding_box': {'geometry.coordinates': req.body['geometry.coordinates']}
            },
            {
              'bool': {
                'should': []
              }
            },
            {
              'bool': {
                'should': []
              }
            }
          ]
        }
      }
    },
    json: true }

  req.body.pilots.forEach(function (pilot) {
    if (checkUserInput(pilot)) {
      options.body.query.bool.must[1].bool.should.push({
        'match': {
          'properties.pilot': {
            'query': pilot,
            'operator': 'and'
          }
        }
      })
    }
  })

  req.body.clubs.forEach(function (club) {
    if (checkUserInput(club)) {
      options.body.query.bool.must[2].bool.should.push({
        'match': {
          'properties.club': {
            'query': club,
            'operator': 'and'
          }
        }
      })
    }
  })

  // TODO Vad händer om elasticsearch är avstängt på servern?

  request(options, function (error, response, body) {
    if (error || !body || body.error) {
      res.status(400)
      res.json({ error: 'Not found' })
      console.log('400 Error in POST /thermals/countinbox')
      return
    }
    res.status(200)
    res.json(body)
  })
})

var airspaceCache = null
var runwayByAirportCache = null

var RUNWAYS_URL = 'https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/runways.csv'

var isPavedSurface = function (surface) {
  if (!surface) {
    return false
  }
  var trimmed = surface.trim()
  var upper = trimmed.toUpperCase()
  if (['ASP', 'ASPH', 'CON', 'PEM', 'BIT', 'CONC'].indexOf(upper) >= 0) {
    return true
  }
  if (upper.indexOf('ASPH') >= 0 || upper.indexOf('ASPHALT') >= 0) {
    return true
  }
  var lower = trimmed.toLowerCase()
  return ['asphalt', 'asfalt', 'asfalto', 'concrete', 'formigó'].indexOf(lower) >= 0
}

var parseCsvLine = function (line) {
  var result = []
  var current = ''
  var inQuotes = false
  for (var i = 0; i < line.length; i++) {
    var char = line[i]
    if (char === '"') {
      inQuotes = !inQuotes
      continue
    }
    if (char === ',' && !inQuotes) {
      result.push(current)
      current = ''
      continue
    }
    current += char
  }
  result.push(current)
  return result
}

var parseRunwaysCsv = function (text) {
  var lines = text.split(/\r?\n/).filter(function (line) {
    return line.trim()
  })
  if (!lines.length) {
    return []
  }
  var headers = parseCsvLine(lines[0])
  var runways = []
  for (var i = 1; i < lines.length; i++) {
    var values = parseCsvLine(lines[i])
    var row = {}
    headers.forEach(function (header, index) {
      row[header] = values[index] || ''
    })
    runways.push(row)
  }
  return runways
}

var bearingDegrees = function (lat1, lon1, lat2, lon2) {
  var phi1 = lat1 * Math.PI / 180
  var phi2 = lat2 * Math.PI / 180
  var dLon = (lon2 - lon1) * Math.PI / 180
  var y = Math.sin(dLon) * Math.cos(phi2)
  var x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon)
  return (Math.atan2(y, x) * 180 / Math.PI + 360) % 360
}

var runwayBearing = function (runway) {
  var lowEnd = parseFloat(runway.le_heading_degT)
  if (!isNaN(lowEnd)) {
    return lowEnd
  }
  var highEnd = parseFloat(runway.he_heading_degT)
  if (!isNaN(highEnd)) {
    return highEnd
  }
  var lat1 = parseFloat(runway.le_latitude_deg)
  var lon1 = parseFloat(runway.le_longitude_deg)
  var lat2 = parseFloat(runway.he_latitude_deg)
  var lon2 = parseFloat(runway.he_longitude_deg)
  if ([lat1, lon1, lat2, lon2].some(isNaN)) {
    return null
  }
  return bearingDegrees(lat1, lon1, lat2, lon2)
}

var buildRunwayLookup = function (runways) {
  var lookup = {}
  runways.forEach(function (runway) {
    if (!runway.airport_ident || runway.airport_ident.indexOf('ES') !== 0) {
      return
    }
    if (!isPavedSurface(runway.surface)) {
      return
    }
    var bearing = runwayBearing(runway)
    if (bearing === null) {
      return
    }
    var length = parseInt(runway.length_ft, 10) || 0
    var existing = lookup[runway.airport_ident]
    if (!existing || length > existing.length) {
      lookup[runway.airport_ident] = {
        bearing: bearing,
        length: length
      }
    }
  })
  return lookup
}

var enrichAirportFeatures = function (features, runwayLookup) {
  features.forEach(function (feature) {
    if (feature.properties.airspaceType !== 'AIRPORT') {
      return
    }
    var runway = runwayLookup[feature.properties.POSITIONINDICATOR]
    feature.properties.hasPavedRunway = !!runway
    feature.properties.runwayBearing = runway ? runway.bearing : 0
  })
}

var finishAirspaceResponse = function (res, features) {
  enrichAirportFeatures(features, runwayByAirportCache || {})
  airspaceCache = { type: 'FeatureCollection', features: features }
  res.status(200)
  res.json(airspaceCache)
}

app.get('/airspace', function (req, res) {
  if (airspaceCache) {
    res.status(200)
    res.json(airspaceCache)
    return
  }

  var lfvWfs = 'https://daim.lfv.se/geoserver/wfs'
  var layers = [
    { typename: 'mais:CTR', airspaceType: 'CTR' },
    { typename: 'mais:TMAW', airspaceType: 'TMA' },
    { typename: 'mais:TIZ', airspaceType: 'TIZ' },
    { typename: 'mais:TIA', airspaceType: 'TIA' },
    { typename: 'mais:DNGA', airspaceType: 'D', cqlFilter: "LOWER='GND'" },
    { typename: 'mais:RSTA', airspaceType: 'R', cqlFilter: "LOWER='GND'" },
    { typename: 'mais:ARP', airspaceType: 'AIRPORT' }
  ]
  var features = []
  var pending = layers.length + 1
  var hasError = false

  var tryFinishAirspace = function () {
    if (pending > 0) {
      return
    }
    if (hasError) {
      res.status(502)
      res.json({ error: 'Failed to fetch airspace data' })
      return
    }
    finishAirspaceResponse(res, features)
  }

  request({ url: RUNWAYS_URL }, function (error, response, body) {
    if (error || !body) {
      runwayByAirportCache = {}
    } else {
      runwayByAirportCache = buildRunwayLookup(parseRunwaysCsv(body))
    }
    pending--
    tryFinishAirspace()
  })

  layers.forEach(function (layer) {
    var url = lfvWfs +
      '?service=WFS&version=1.1.0&request=GetFeature&typename=' + layer.typename +
      '&outputFormat=application/json&srsname=EPSG:4326'
    if (layer.cqlFilter) {
      url += '&CQL_FILTER=' + encodeURIComponent(layer.cqlFilter)
    }

    request({ url: url, json: true }, function (error, response, body) {
      if (error || !body || !body.features) {
        hasError = true
      } else {
        body.features.forEach(function (feature) {
          feature.properties = feature.properties || {}
          feature.properties.airspaceType = layer.airspaceType
          features.push(feature)
        })
      }

      pending--
      tryFinishAirspace()
    })
  })
})

app.get('/thermals/count', function (req, res) {
  // Prepare a request to Elastic in order to get the number of thermals in tha db
  var options = {
    method: 'POST',
    url: elasticAddress + '/map/thermals/_count',
    headers: {
      'content-type': 'application/json'
    },
    body: {
      query: {
        match_all: {}
      }
    },
    json: true
  }

  // TODO Vad händer om elasticsearch är avstängt på servern?
  request(options, function (error, response, body) {
    if (error) {
      res.status(400)
      res.json({ error: 'Not found' })
    }
    res.status(200)
    res.send(body)
  })
})

// Error handlers
app.use(function (req, res) {
  res.status(404)

  res.format({
    html: function () {
      res.sendFile(path.join(__dirname, '/public/error404.html'))
    },
    json: function () {
      res.json({ error: 'Not found' })
    },
    default: function () {
      res.type('txt').send('Not found')
    }
  })
})

// START THE SERVER
// =============================================================================
var server = app.listen(port, function () {
  console.log('Server listening on port ' + port)
})

server.on('error', function (err) {
  if (err.code === 'EADDRINUSE') {
    console.error('Port ' + port + ' is already in use. Stop the other server with:')
    console.error('  kill $(lsof -ti :' + port + ')')
    process.exit(1)
  }
  throw err
})

var shutdown = function () {
  server.close(function () {
    process.exit(0)
  })
}

process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)
