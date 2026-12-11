FROM python:3.13-alpine
WORKDIR /app
# Standard library only: nothing is downloaded at build time.
COPY auth.py access.py mailer.py osticket.py page.html ./
ENV PYTHONUNBUFFERED=1
# Accounts, links and sessions live in a volume (SQLite)
VOLUME /data
EXPOSE 8000
CMD ["python", "auth.py"]
