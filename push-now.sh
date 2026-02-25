#!/bin/bash
echo "🚀 Ready to push teamleader-mcp updates..."
echo ""
echo "Commits to push:"
git log origin/main..HEAD --oneline
echo ""
echo "Waiting for .bitbucket-password file..."

while [ ! -f .bitbucket-password ]; do
  sleep 1
done

echo "✅ Pushing..."
git push https://yamebe:$(cat .bitbucket-password)@bitbucket.org/weichieprojects/teamleader-mcp.git main

if [ $? -eq 0 ]; then
  echo "✅ Push successful!"
  rm .bitbucket-password
else
  echo "❌ Push failed"
fi