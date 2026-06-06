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
    { typename: 'mais:DNGA', airspaceType: 'D', cqlFilter: "LOWER='GND'" },
    { typename: 'mais:RSTA', airspaceType: 'R', cqlFilter: "LOWER='GND'" }
  ]
  var features = []
  var pending = layers.length
  var hasError = false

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
      if (pending === 0) {
        if (hasError) {
          res.status(502)
          res.json({ error: 'Failed to fetch airspace data' })
          return
        }
        airspaceCache = { type: 'FeatureCollection', features: features }
        res.status(200)
        res.json(airspaceCache)
      }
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
app.listen(port, function () {
  console.log('Server listening on port ' + port)
})
