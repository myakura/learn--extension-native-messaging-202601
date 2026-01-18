#!/bin/sh
DIR="$( cd "$( dirname "$0" )" && pwd )"
exec node "$DIR/save-to-markdown.mjs"
